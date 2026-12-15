from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.db.session import get_db
from app.models.entities import Character, CharacterImage, Project, ProjectCharacterLink
from app.schemas.studio import CharacterCreate, CharacterOut, CharacterUpdate
from app.services.media_service import safe_delete_file, validate_and_save_image
from app.services.serializers import serialize_character

router = APIRouter(prefix="/characters", tags=["characters"])


def _load_character_or_404(db: Session, character_id: str) -> Character:
    stmt = (
        select(Character)
        .where(Character.id == character_id)
        .options(selectinload(Character.images))
        .execution_options(populate_existing=True)
    )
    char = db.scalars(stmt).first()
    if not char:
        raise HTTPException(status_code=404, detail="Character not found.")
    return char


@router.get("", response_model=list[CharacterOut])
def list_characters(
    project_id: str | None = None,
    include_global: bool = True,
    db: Session = Depends(get_db),
):
    if project_id:
        linked_ids = select(ProjectCharacterLink.character_id).where(
            ProjectCharacterLink.project_id == project_id
        )
        cond = Character.id.in_(linked_ids)
        if include_global:
            cond = or_(cond, Character.is_global.is_(True))
        stmt = (
            select(Character)
            .where(cond)
            .options(selectinload(Character.images))
            .order_by(Character.created_at.desc())
        )
    else:
        stmt = (
            select(Character)
            .options(selectinload(Character.images))
            .order_by(Character.created_at.desc())
        )
    return [serialize_character(c) for c in db.scalars(stmt).all()]


@router.post("", response_model=CharacterOut, status_code=201)
def create_character(payload: CharacterCreate, db: Session = Depends(get_db)):
    if payload.project_id:
        proj = db.get(Project, payload.project_id)
        if not proj:
            raise HTTPException(status_code=404, detail="Target project not found.")

    char = Character(
        owner_project_id=payload.project_id,
        is_global=payload.is_global,
        name=payload.name.strip(),
        role=payload.role.strip() or "Character",
        description=payload.description.strip(),
        appearance_notes=payload.appearance_notes.strip(),
    )
    db.add(char)
    db.flush()

    if payload.project_id:
        db.add(ProjectCharacterLink(project_id=payload.project_id, character_id=char.id))

    db.commit()
    return serialize_character(_load_character_or_404(db, char.id))


@router.patch("/{character_id}", response_model=CharacterOut)
def update_character(character_id: str, payload: CharacterUpdate, db: Session = Depends(get_db)):
    char = _load_character_or_404(db, character_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(char, k, v.strip() if isinstance(v, str) else v)
    char.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_character(_load_character_or_404(db, character_id))


@router.delete("/{character_id}")
def delete_character(character_id: str, db: Session = Depends(get_db)):
    char = _load_character_or_404(db, character_id)
    for img in char.images:
        safe_delete_file(img.file_path)
    db.delete(char)
    db.commit()
    return {"deleted": True, "character_id": character_id}


@router.post("/{character_id}/attach/{project_id}", response_model=CharacterOut)
def attach_character_to_project(character_id: str, project_id: str, db: Session = Depends(get_db)):
    char = _load_character_or_404(db, character_id)
    if not db.get(Project, project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    existing = db.scalars(
        select(ProjectCharacterLink).where(
            ProjectCharacterLink.project_id == project_id,
            ProjectCharacterLink.character_id == character_id,
        )
    ).first()
    if not existing:
        db.add(ProjectCharacterLink(project_id=project_id, character_id=character_id))
        db.commit()
    return serialize_character(char)


@router.delete("/{character_id}/detach/{project_id}")
def detach_character_from_project(character_id: str, project_id: str, db: Session = Depends(get_db)):
    link = db.scalars(
        select(ProjectCharacterLink).where(
            ProjectCharacterLink.project_id == project_id,
            ProjectCharacterLink.character_id == character_id,
        )
    ).first()
    if link:
        db.delete(link)
        db.commit()
    return {"detached": True}


@router.post("/{character_id}/images", response_model=CharacterOut)
async def upload_character_images(
    character_id: str,
    files: list[UploadFile] = File(...),
    label: str = Form("Reference"),
    db: Session = Depends(get_db),
):
    char = _load_character_or_404(db, character_id)
    dest_dir = settings.characters_dir / character_id
    has_primary = any(img.is_primary for img in char.images)

    for idx, upload in enumerate(files):
        path, mime, width, height, size_bytes = await validate_and_save_image(upload, dest_dir)
        img = CharacterImage(
            character_id=character_id,
            file_path=str(path),
            original_filename=upload.filename or path.name,
            mime_type=mime,
            width=width,
            height=height,
            size_bytes=size_bytes,
            is_primary=(not has_primary and idx == 0),
            label=label.strip() or "Reference",
        )
        db.add(img)

    char.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_character(_load_character_or_404(db, character_id))


@router.post("/{character_id}/images/{image_id}/replace", response_model=CharacterOut)
async def replace_character_image(
    character_id: str,
    image_id: str,
    file: UploadFile = File(...),
    label: str | None = Form(None),
    db: Session = Depends(get_db),
):
    char = _load_character_or_404(db, character_id)
    target = next((img for img in char.images if img.id == image_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Character image not found.")

    dest_dir = settings.characters_dir / character_id
    path, mime, width, height, size_bytes = await validate_and_save_image(file, dest_dir)
    old_path = target.file_path
    target.file_path = str(path)
    target.original_filename = file.filename or path.name
    target.mime_type = mime
    target.width = width
    target.height = height
    target.size_bytes = size_bytes
    if label is not None:
        target.label = label.strip() or target.label
    char.updated_at = datetime.now(timezone.utc)
    db.commit()
    safe_delete_file(old_path)
    return serialize_character(_load_character_or_404(db, character_id))


@router.post("/{character_id}/images/{image_id}/primary", response_model=CharacterOut)
def set_primary_character_image(character_id: str, image_id: str, db: Session = Depends(get_db)):
    char = _load_character_or_404(db, character_id)
    found = False
    for img in char.images:
        if img.id == image_id:
            img.is_primary = True
            found = True
        else:
            img.is_primary = False
    if not found:
        raise HTTPException(status_code=404, detail="Character image not found.")
    db.commit()
    return serialize_character(_load_character_or_404(db, character_id))


@router.delete("/{character_id}/images/{image_id}", response_model=CharacterOut)
def delete_character_image(character_id: str, image_id: str, db: Session = Depends(get_db)):
    char = _load_character_or_404(db, character_id)
    target = next((img for img in char.images if img.id == image_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Character image not found.")
    was_primary = target.is_primary
    safe_delete_file(target.file_path)
    db.delete(target)
    db.flush()

    if was_primary:
        remaining = [img for img in char.images if img.id != image_id]
        if remaining:
            remaining[0].is_primary = True

    char.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_character(_load_character_or_404(db, character_id))
