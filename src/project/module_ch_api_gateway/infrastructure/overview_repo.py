from datetime import datetime, timedelta
from typing import Optional

from project.module_ch_api_gateway.infrastructure.db import DatabaseManager


class OverviewRepository:
    REQUEST_RETENTION_DAYS = 35

    def __init__(self, db: DatabaseManager):
        self.db = db

    @property
    def is_connected(self) -> bool:
        return self.db.is_connected

    async def record_request(
            self,
            kind: str,
            list_id: Optional[int],
            list_name: str,
            client_ip: str,
            username: str,
    ) -> None:
        async with self.db.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO overview_requests
                        (kind, list_id, list_name, client_ip, username)
                    VALUES ($1, $2, $3, $4, $5)
                    """,
                    kind, list_id, list_name, client_ip, username,
                )
                await conn.execute(
                    """
                    DELETE FROM overview_requests
                    WHERE requested_at < now() - make_interval(days => $1)
                    """,
                    self.REQUEST_RETENTION_DAYS,
                )

    async def get_request_buckets(
            self,
            start: datetime,
            end: datetime,
            interval: timedelta,
    ):
        async with self.db.pool.acquire() as conn:
            return await conn.fetch(
                """
                SELECT date_bin($3::interval, requested_at, $1) AS start,
                       kind,
                       list_id,
                       count(*) AS count
                FROM overview_requests
                WHERE requested_at >= $1 AND requested_at < $2
                GROUP BY start, kind, list_id
                """,
                start, end, interval,
            )

    async def get_delivery_buckets(
            self,
            start: datetime,
            end: datetime,
            interval: timedelta,
    ):
        async with self.db.pool.acquire() as conn:
            return await conn.fetch(
                """
                SELECT date_bin($3::interval, downloaded_at, $1) AS start,
                       list_id,
                       count(*) AS count,
                       sum(item_count) AS items
                FROM feed_list_remote_downloads
                WHERE downloaded_at >= $1 AND downloaded_at < $2
                GROUP BY start, list_id
                """,
                start, end, interval,
            )

    async def get_lists(self):
        async with self.db.pool.acquire() as conn:
            return await conn.fetch(
                """
                SELECT l.id,
                       l.name,
                       l.status,
                       l.source_type,
                       l.current_version,
                       coalesce(cur.item_count, 0) AS item_count,
                       l.created_at,
                       l.updated_at
                FROM feed_lists l
                LEFT JOIN feed_list_versions cur
                       ON cur.list_id = l.id
                      AND cur.version = l.current_version
                WHERE l.status <> 'deleting'
                ORDER BY l.updated_at DESC, l.id DESC
                """
            )

    async def get_list_versions(self):
        async with self.db.pool.acquire() as conn:
            return await conn.fetch(
                """
                SELECT list_id, version, item_count, created_at, build_kind
                FROM feed_list_versions
                WHERE status = 'history'
                ORDER BY list_id, version DESC
                """
            )
