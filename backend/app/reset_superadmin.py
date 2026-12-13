"""
Offline CLI Recovery Utility for Super Admin Lockout.
Requires direct physical/SSH server access (never exposed over HTTP).

Usage:
    python -m app.reset_superadmin --username superadmin --password "NewStrongPassword123!"
"""

import argparse
import sys
from datetime import datetime, timezone
from sqlalchemy import func, select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models.entities import User, UserRole, UserSession
from app.services.activity_service import log_activity


def main() -> int:
    parser = argparse.ArgumentParser(description="EFAMS Offline Super Admin Password Recovery")
    parser.add_argument("--username", required=True, help="Super Admin username")
    parser.add_argument("--password", required=True, help="New temporary password (min 8 chars)")
    args = parser.parse_args()

    if len(args.password) < 8:
        print("Error: Password must be at least 8 characters long.", file=sys.stderr)
        return 1

    with SessionLocal() as db:
        user = db.scalar(
            select(User).where(
                func.lower(User.username) == args.username.strip().lower(),
                User.role == UserRole.SUPER_ADMIN.value,
            )
        )
        if not user:
            print(f"Error: Super Admin account '{args.username}' not found.", file=sys.stderr)
            return 1

        user.password_hash = hash_password(args.password)
        user.must_change_password = True
        now = datetime.now(timezone.utc)
        active_sessions = db.scalars(
            select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
        ).all()
        for sess in active_sessions:
            sess.revoked_at = now

        log_activity(
            db,
            actor_id=user.id,
            actor_role=UserRole.SUPER_ADMIN.value,
            admin_scope_id=None,
            action="SUPER_ADMIN_CLI_RECOVERY",
            entity_type="User",
            entity_id=user.id,
            metadata_json={"username": user.username, "sessions_revoked": len(active_sessions)},
        )
        db.commit()
        print(f"Success: Super Admin '{user.username}' password reset. Must change password on next login.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
