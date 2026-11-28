import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    CaregiverToken,
    CaregiverUnlockRequest,
    UserCreate,
    UserOut,
    UserPreferencesUpdate,
    UserProfileUpdate,
)
from app.security import (
    caregiver_user_id,
    check_pin_attempts,
    clear_pin_failures,
    create_caregiver_token,
    ensure_same_user,
    friendly_error,
    hash_pin,
    record_pin_failure,
    verify_pin,
)
from app.services.dose_service import get_user_or_404

router = APIRouter(prefix="/users", tags=["users & caregiver lock"])


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, db: Session = Depends(get_db)):
    data = body.model_dump(exclude={"caregiver_pin"})
    user = User(**data, caregiver_pin_hash=hash_pin(body.caregiver_pin))
    db.add(user)
    db.commit()
    return user


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: uuid.UUID, db: Session = Depends(get_db)):
    return get_user_or_404(db, user_id)


@router.patch("/{user_id}/preferences", response_model=UserOut)
def update_preferences(user_id: uuid.UUID, body: UserPreferencesUpdate, db: Session = Depends(get_db)):
    """Theme, Large Text, voice language, preferred name. No lock needed."""
    user = get_user_or_404(db, user_id)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(user, key, value)
    db.commit()
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_profile(
    user_id: uuid.UUID,
    body: UserProfileUpdate,
    db: Session = Depends(get_db),
    token_user: uuid.UUID = Depends(caregiver_user_id),
):
    ensure_same_user(token_user, user_id)
    user = get_user_or_404(db, user_id)
    data = body.model_dump(exclude_unset=True)
    if new_pin := data.pop("new_caregiver_pin", None):
        user.caregiver_pin_hash = hash_pin(new_pin)
    for key, value in data.items():
        setattr(user, key, value)
    db.commit()
    return user


@router.post("/{user_id}/unlock", response_model=CaregiverToken)
def caregiver_unlock(user_id: uuid.UUID, body: CaregiverUnlockRequest, db: Session = Depends(get_db)):
    """Exchange the 4-digit Caregiver PIN for a short-lived token.

    On the phone, a successful biometric check releases the stored PIN to this same endpoint.
    """
    user = get_user_or_404(db, user_id)
    check_pin_attempts(user_id)
    if not verify_pin(body.pin, user.caregiver_pin_hash):
        record_pin_failure(user_id)
        raise friendly_error(status.HTTP_401_UNAUTHORIZED, "wrong_pin", "That PIN is not right. Please try again.")
    clear_pin_failures(user_id)
    token, expires = create_caregiver_token(user_id)
    return CaregiverToken(token=token, expires_at=expires)
