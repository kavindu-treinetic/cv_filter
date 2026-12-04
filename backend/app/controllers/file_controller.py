from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse as FileDownload

from app.core.dependencies import ServiceFactory, get_current_user, get_services
from app.dtos.common import ApiResponse, MessageResponse
from app.dtos.file_dto import FileResponse
from app.entities.user import User

router = APIRouter(prefix="/api/files", tags=["files"])


@router.post("", response_model=ApiResponse[FileResponse], status_code=status.HTTP_201_CREATED,
             summary="Upload a CV or JD (.pdf, .doc, .docx, max 5 MB). Same file again returns the existing record.")
async def upload_file(
    file: UploadFile = File(...),
    kind: Literal["cv", "jd"] = Form(...),
    user: User = Depends(get_current_user),
    services: ServiceFactory = Depends(get_services),
):
    data = await file.read(services.settings.max_upload_bytes + 1)
    stored = await services.files.upload(user, kind, file.filename or "", data)
    return ApiResponse(data=FileResponse.from_entity(stored))


@router.get("", response_model=ApiResponse[list[FileResponse]], summary="My uploaded files")
async def list_files(kind: Literal["cv", "jd"] | None = Query(default=None), user: User = Depends(get_current_user),
                     services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[FileResponse.from_entity(f) for f in await services.files.list_own(user, kind)])


@router.get("/{file_id}", response_model=ApiResponse[FileResponse], summary="File metadata")
async def get_file(file_id: str, user: User = Depends(get_current_user), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=FileResponse.from_entity(await services.files.get_owned(user, file_id)))


@router.get("/{file_id}/download", summary="Download the original file (owner only)",
            responses={200: {"content": {"application/octet-stream": {}}}})
async def download_file(file_id: str, user: User = Depends(get_current_user),
                        services: ServiceFactory = Depends(get_services)):
    f = await services.files.get_owned(user, file_id)
    return FileDownload(services.files.path_of(f), media_type=f.mime_type, filename=f.original_name)


@router.delete("/{file_id}", response_model=ApiResponse[MessageResponse],
               summary="Delete a file and everything derived from it (profile, scores, analyses, roadmaps)")
async def delete_file(file_id: str, user: User = Depends(get_current_user),
                      services: ServiceFactory = Depends(get_services)):
    await services.files.delete(user, file_id)
    return ApiResponse(data=MessageResponse(message="File and derived data deleted"))
