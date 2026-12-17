import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone

from project.module_ch_api_gateway.infrastructure.overview_repo import OverviewRepository

logger = logging.getLogger("ch-api-gateway.overview")

PERIODS = {
    "24h": timedelta(days=1),
    "7d": timedelta(days=7),
}

BUCKET_SECONDS = {
    "24h": 3600,
    "7d": 86400,
}

CACHE_REFRESH_SECONDS = 300
CACHE_INITIAL_RETRY_SECONDS = 60


def _int(value) -> int:
    return int(value or 0)


def _parse_datetime(value) -> datetime:
    if isinstance(value, datetime):
        result = value
    else:
        result = datetime.fromisoformat(str(value).replace("Z", "+00:00"))

    if result.tzinfo is None:
        return result.replace(tzinfo=timezone.utc)
    return result.astimezone(timezone.utc)


def _iso(value):
    if value is None:
        return None
    return _parse_datetime(value).isoformat()


def _timestamp(value) -> int:
    return int(_parse_datetime(value).timestamp())


def _sql_datetime(value) -> str:
    return _parse_datetime(value).strftime("%Y-%m-%d %H:%M:%S")


def _sql_datetime_list(values) -> str:
    return ", ".join(
        f"toDateTime('{_sql_datetime(value)}', 'UTC')"
        for value in values
    )


def _preset_from_run_id(run_id: str) -> str:
    if run_id.startswith("preset:"):
        return run_id.split(":", 2)[1]
    return "general"


def _add_risk(target: dict, risk: str, count: int = 1) -> None:
    target[risk] = target.get(risk, 0) + count


class OverviewService:
    def __init__(
            self,
            ch_client,
            repo: OverviewRepository,
            geoip_client,
            preset_keys,
    ):
        self.ch_client = ch_client
        self.repo = repo
        self.geoip_client = geoip_client
        self.preset_keys = ["general", *preset_keys]
        self._cache = {}
        self._cache_task = None

    async def _rows(self, query: str) -> list[dict]:
        result = await self.ch_client.fetch_json(query)
        return result.get("data", [])

    async def record_request(
            self,
            kind: str,
            list_id,
            list_name: str,
            client_ip: str,
            username: str,
    ) -> None:
        try:
            await self.repo.record_request(
                kind,
                list_id,
                list_name,
                client_ip,
                username,
            )
        except Exception as e:
            logger.error(
                "action=overview_request_record_failed kind=%s list_id=%s error=%s",
                kind, list_id, str(e),
            )

    async def get_overview(self, period: str) -> dict:
        if period not in PERIODS:
            raise ValueError("period должен быть 24h или 7d")

        try:
            return self._cache[period]
        except KeyError:
            raise LookupError(
                "Обзор ещё загружается, повторите запрос позже"
            ) from None

    def start_cache(self) -> None:
        if self._cache_task is not None:
            return

        self._cache_task = asyncio.create_task(
            self._cache_loop(),
            name="overview-cache",
        )

    async def stop_cache(self) -> None:
        task = self._cache_task
        if task is None:
            return

        self._cache_task = None
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass

    async def _cache_loop(self) -> None:
        next_attempt = {period: 0.0 for period in PERIODS}

        while True:
            for period in PERIODS:
                if time.monotonic() < next_attempt[period]:
                    continue

                try:
                    overview = await self._build_overview(period)
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    delay = (
                        CACHE_INITIAL_RETRY_SECONDS
                        if period not in self._cache
                        else CACHE_REFRESH_SECONDS
                    )
                    logger.error(
                        "action=overview_cache_refresh_failed period=%s "
                        "retry_in_sec=%d cached=%s error=%s",
                        period,
                        delay,
                        period in self._cache,
                        str(e),
                    )
                else:
                    self._cache[period] = overview
                    delay = CACHE_REFRESH_SECONDS
                    logger.info(
                        "action=overview_cache_refreshed period=%s "
                        "captured_at=%s",
                        period,
                        overview["capturedAt"],
                    )

                next_attempt[period] = time.monotonic() + delay

            await asyncio.sleep(
                max(
                    1.0,
                    min(next_attempt.values()) - time.monotonic(),
                )
            )

    async def _build_overview(self, period: str) -> dict:
        if period not in PERIODS:
            raise ValueError("period должен быть 24h или 7d")

        captured_at = datetime.now(timezone.utc).replace(microsecond=0)
        end = captured_at
        duration = PERIODS[period]
        start = end - duration
        bucket_seconds = BUCKET_SECONDS[period]
        interval = timedelta(seconds=bucket_seconds)

        (
            event_data,
            reputation_data,
            request_rows,
            delivery_rows,
            list_rows,
            version_rows,
        ) = await asyncio.gather(
            self._load_events(period, start, end),
            self._load_reputation(),
            self.repo.get_request_buckets(start, end, interval),
            self.repo.get_delivery_buckets(start, end, interval),
            self.repo.get_lists(),
            self.repo.get_list_versions(),
        )

        buckets = event_data["buckets"]
        self._merge_requests(buckets, request_rows, delivery_rows)

        reputation, geo, movement = reputation_data

        return {
            "capturedAt": _iso(captured_at),
            "lastSeen": event_data["lastSeen"],
            "from": _iso(start),
            "to": _iso(end),
            "unique": event_data["unique"],
            "previous": event_data["previous"],
            "events": event_data["events"],
            "previousEvents": event_data["previousEvents"],
            "sources": event_data["sources"],
            "shared": event_data["shared"],
            "observations": event_data["observations"],
            "buckets": buckets,
            "reputation": reputation,
            "geo": geo,
            "movement": movement,
            "lists": self._build_lists(list_rows, version_rows),
            "firstLog": event_data["firstLog"],
        }

    async def _load_events(
            self,
            period: str,
            start: datetime,
            end: datetime,
    ) -> dict:
        duration = end - start
        previous_start = start - duration

        current_condition = (
            f"blocked_at >= toDateTime('{_sql_datetime(start)}', 'UTC') "
            f"AND blocked_at < toDateTime('{_sql_datetime(end)}', 'UTC')"
        )
        previous_condition = (
            f"blocked_at >= toDateTime('{_sql_datetime(previous_start)}', 'UTC') "
            f"AND blocked_at < toDateTime('{_sql_datetime(start)}', 'UTC')"
        )
        full_condition = (
            f"blocked_at >= toDateTime('{_sql_datetime(previous_start)}', 'UTC') "
            f"AND blocked_at < toDateTime('{_sql_datetime(end)}', 'UTC')"
        )

        bucket_seconds = BUCKET_SECONDS[period]
        start_unix = int(start.timestamp())
        bucket_expression = f"""
            toDateTime(
                {start_unix}
                + intDiv(
                    toUnixTimestamp(blocked_at) - {start_unix},
                    {bucket_seconds}
                ) * {bucket_seconds},
                'UTC'
            )
        """.strip()

        summary_query = f"""
            SELECT countIf({current_condition}) AS events,
                   uniqExactIf(ip_address, {current_condition}) AS unique,
                   countIf({previous_condition}) AS previousEvents,
                   uniqExactIf(ip_address, {previous_condition}) AS previous
            FROM feedgen.blocked_ips
            WHERE {full_condition}
        """

        sources_query = f"""
            SELECT source,
                   uniqExactIf(ip_address, {current_condition}) AS unique,
                   countIf({current_condition}) AS events,
                   countIf({previous_condition}) AS previousEvents
            FROM feedgen.blocked_ips
            WHERE {full_condition}
            GROUP BY source
            ORDER BY events DESC
        """

        shared_query = f"""
            SELECT count() AS shared
            FROM (
                SELECT ip_address
                FROM feedgen.blocked_ips
                WHERE {current_condition}
                GROUP BY ip_address
                HAVING uniqExact(source) > 1
            )
        """

        buckets_query = f"""
            SELECT {bucket_expression} AS start,
                   uniqExact(ip_address) AS unique,
                   count() AS events
            FROM feedgen.blocked_ips
            WHERE {current_condition}
            GROUP BY start
            ORDER BY start
        """

        observations_query = f"""
            SELECT b.ip_address AS ip_address,
                   countIf({current_condition}) AS events,
                   countIf({previous_condition}) AS previousEvents,
                   any(g.country) AS country
            FROM feedgen.blocked_ips AS b
            LEFT ANY JOIN (
                SELECT ip_address,
                       argMax(country_iso, updated_at) AS country
                FROM feedgen.ip_geo_cache
                GROUP BY ip_address
            ) AS g ON b.ip_address = g.ip_address
            WHERE {full_condition}
            GROUP BY b.ip_address
        """

        log_range_query = """
            SELECT min(blocked_at) AS firstLog,
                   max(blocked_at) AS lastSeen
            FROM feedgen.blocked_ips
        """

        (
            summary_rows,
            source_rows,
            shared_rows,
            bucket_rows,
            observation_rows,
            log_range_rows,
        ) = await asyncio.gather(
            self._rows(summary_query),
            self._rows(sources_query),
            self._rows(shared_query),
            self._rows(buckets_query),
            self._rows(observations_query),
            self._rows(log_range_query),
        )

        summary = summary_rows[0] if summary_rows else {}
        log_range = log_range_rows[0] if log_range_rows else {}

        buckets = {}
        bucket_count = int(duration.total_seconds()) // bucket_seconds

        for index in range(bucket_count):
            bucket_start = int(start.timestamp()) + index * bucket_seconds
            buckets[bucket_start] = {
                "start": _iso(datetime.fromtimestamp(bucket_start, timezone.utc)),
                "end": _iso(datetime.fromtimestamp(
                    bucket_start + bucket_seconds,
                    timezone.utc,
                )),
                "unique": 0,
                "events": 0,
                "requests": {
                    "data": 0,
                    "feeds": 0,
                    "lists": {},
                },
                "deliveries": {
                    "counts": {},
                    "items": {},
                },
            }

        for row in bucket_rows:
            key = _timestamp(row["start"])
            if key in buckets:
                buckets[key]["unique"] = _int(row["unique"])
                buckets[key]["events"] = _int(row["events"])

        observation_rows = await asyncio.to_thread(
            self.geoip_client.enrich_batch,
            observation_rows,
        )

        return {
            "events": _int(summary.get("events")),
            "unique": _int(summary.get("unique")),
            "previousEvents": _int(summary.get("previousEvents")),
            "previous": _int(summary.get("previous")),
            "sources": [
                {
                    "source": row.get("source"),
                    "unique": _int(row.get("unique")),
                    "events": _int(row.get("events")),
                    "previousEvents": _int(row.get("previousEvents")),
                }
                for row in source_rows
                if _int(row.get("events")) > 0
            ],
            "shared": _int(shared_rows[0].get("shared")) if shared_rows else 0,
            "observations": self._build_observations(observation_rows),
            "buckets": list(buckets.values()),
            "lastSeen": _iso(log_range.get("lastSeen")),
            "firstLog": _iso(log_range.get("firstLog")),
        }

    @staticmethod
    def _build_observations(rows: list[dict]) -> dict:
        countries = {}
        networks = {}
        country_events = 0
        asn_events = 0
        new_ips = 0
        repeated_ips = 0

        for row in rows:
            events = _int(row.get("events"))
            previous_events = _int(row.get("previousEvents"))

            if events:
                if previous_events:
                    repeated_ips += 1
                else:
                    new_ips += 1

            country = row.get("country")
            if country and country != "ZZ":
                group = countries.setdefault(country, {
                    "id": country,
                    "unique": 0,
                    "events": 0,
                    "previousEvents": 0,
                })
                group["unique"] += int(events > 0)
                group["events"] += events
                group["previousEvents"] += previous_events
                country_events += events

            asn = row.get("asn_number")
            if asn is not None:
                key = int(asn)
                group = networks.setdefault(key, {
                    "id": key,
                    "unique": 0,
                    "events": 0,
                    "previousEvents": 0,
                    "name": row.get("asn_org"),
                })
                group["unique"] += int(events > 0)
                group["events"] += events
                group["previousEvents"] += previous_events
                asn_events += events

        sort_key = lambda row: (-row["events"], row["id"])

        return {
            "countries": sorted(
                (row for row in countries.values() if row["events"]),
                key=sort_key,
            )[:12],
            "networks": sorted(
                (row for row in networks.values() if row["events"]),
                key=sort_key,
            )[:12],
            "countryEvents": country_events,
            "asnEvents": asn_events,
            "newIps": new_ips,
            "repeatedIps": repeated_ips,
        }

    @staticmethod
    def _merge_requests(
            buckets: list[dict],
            request_rows,
            delivery_rows,
    ) -> None:
        by_start = {
            _timestamp(bucket["start"]): bucket
            for bucket in buckets
        }

        for row in request_rows:
            bucket = by_start.get(_timestamp(row["start"]))
            if bucket is None:
                continue

            count = _int(row["count"])
            kind = row["kind"]

            if kind == "data":
                bucket["requests"]["data"] += count
                continue

            if kind != "feed":
                continue

            bucket["requests"]["feeds"] += count
            list_key = (
                str(row["list_id"])
                if row["list_id"] is not None
                else "other"
            )
            lists = bucket["requests"]["lists"]
            lists[list_key] = lists.get(list_key, 0) + count

        for row in delivery_rows:
            bucket = by_start.get(_timestamp(row["start"]))
            if bucket is None:
                continue

            list_key = str(row["list_id"])
            counts = bucket["deliveries"]["counts"]
            items = bucket["deliveries"]["items"]

            counts[list_key] = counts.get(list_key, 0) + _int(row["count"])
            items[list_key] = items.get(list_key, 0) + _int(row["items"])

    async def _load_reputation(self):
        snapshot_rows = await self._rows(
            """
            SELECT run_id, computed_at
            FROM feedgen.ip_reputation_snapshots
            WHERE startsWith(run_id, 'iprep_')
            ORDER BY computed_at DESC, run_id DESC
            LIMIT 2
            """
        )

        geo = {
            preset: {
                "countries": {},
                "networks": {},
                "knownCountry": {},
                "knownAsn": {},
            }
            for preset in self.preset_keys
        }
        movement = {
            preset: {"entered": 0, "left": 0}
            for preset in self.preset_keys
        }

        if not snapshot_rows:
            return {}, geo, movement

        times = [row["computed_at"] for row in snapshot_rows]
        current_time = times[0]
        previous_time = times[1] if len(times) > 1 else None

        reputation = {
            _iso(time): {preset: {} for preset in self.preset_keys}
            for time in times
        }

        counts_query = f"""
            SELECT computed_at, run_id, risk_level, count() AS count
            FROM feedgen.ip_reputation_snapshots
            WHERE computed_at IN ({_sql_datetime_list(times)})
              AND (
                  startsWith(run_id, 'iprep_')
                  OR startsWith(run_id, 'preset:')
              )
            GROUP BY computed_at, run_id, risk_level
        """

        current_geo_query = f"""
            SELECT run_id, ip_address, risk_level, geo_country
            FROM feedgen.ip_reputation_snapshots
            WHERE computed_at = toDateTime('{_sql_datetime(current_time)}', 'UTC')
              AND (
                  startsWith(run_id, 'iprep_')
                  OR startsWith(run_id, 'preset:')
              )
        """

        tasks = [
            self._rows(counts_query),
            self._rows(current_geo_query),
        ]

        if previous_time is not None:
            tasks.append(self._rows(f"""
                SELECT computed_at, run_id, ip_address
                FROM feedgen.ip_reputation_snapshots
                WHERE computed_at IN ({_sql_datetime_list(times)})
                  AND score >= 60
                  AND (
                      startsWith(run_id, 'iprep_')
                      OR startsWith(run_id, 'preset:')
                  )
                GROUP BY computed_at, run_id, ip_address
            """))

        results = await asyncio.gather(*tasks)
        count_rows = results[0]
        current_geo_rows = results[1]
        movement_rows = results[2] if previous_time is not None else []

        for row in count_rows:
            preset = _preset_from_run_id(row["run_id"])
            if preset not in self.preset_keys:
                continue

            snapshot_key = _iso(row["computed_at"])
            reputation[snapshot_key][preset][row["risk_level"]] = _int(row["count"])

        current_geo_rows = await asyncio.to_thread(
            self.geoip_client.enrich_batch,
            current_geo_rows,
        )

        for row in current_geo_rows:
            preset = _preset_from_run_id(row["run_id"])
            if preset not in self.preset_keys:
                continue

            risk = row["risk_level"]
            target = geo[preset]
            country = row.get("geo_country")

            if country and country != "ZZ":
                _add_risk(target["knownCountry"], risk)
                country_group = target["countries"].setdefault(country, {
                    "risks": {},
                })
                _add_risk(country_group["risks"], risk)

            asn = row.get("asn_number")
            if asn is not None:
                _add_risk(target["knownAsn"], risk)
                asn_key = str(int(asn))
                network_group = target["networks"].setdefault(asn_key, {
                    "risks": {},
                    "name": row.get("asn_org"),
                })
                _add_risk(network_group["risks"], risk)

        if previous_time is not None:
            ip_sets = {}

            for row in movement_rows:
                preset = _preset_from_run_id(row["run_id"])
                if preset not in self.preset_keys:
                    continue

                key = (_iso(row["computed_at"]), preset)
                ip_sets.setdefault(key, set()).add(row["ip_address"])

            for preset in self.preset_keys:
                current = ip_sets.get((_iso(current_time), preset), set())
                previous = ip_sets.get((_iso(previous_time), preset), set())
                movement[preset] = {
                    "entered": len(current - previous),
                    "left": len(previous - current),
                }

        return reputation, geo, movement

    @staticmethod
    def _build_lists(list_rows, version_rows) -> list[dict]:
        versions_by_list = {}

        for row in version_rows:
            versions_by_list.setdefault(row["list_id"], []).append(dict(row))

        result = []
        for row in list_rows:
            item = dict(row)
            item["versions"] = versions_by_list.get(item["id"], [])
            result.append(item)

        return result
