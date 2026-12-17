import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from project.module_ch_api_gateway.api.dependencies.dependencies import get_current_user
from project.module_ch_api_gateway.services.overview_service import OverviewService

logger = logging.getLogger("ch-api-gateway.overview")

router = APIRouter(tags=["Overview"])


def get_overview_service(request: Request) -> OverviewService:
    return request.app.state.overview_service


@router.get("/api/overview")
async def get_overview(
        period: str = Query("24h", pattern="^(24h|7d)$"),
        service: OverviewService = Depends(get_overview_service),
        user=Depends(get_current_user),
):
    try:
        return await service.get_overview(period)
    except LookupError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(
            "action=overview_failed period=%s error=%s",
            period,
            str(e),
        )
        raise HTTPException(
            status_code=503,
            detail="Источник данных временно недоступен",
        )
