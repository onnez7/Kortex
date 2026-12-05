#!/usr/bin/env python3
"""
Headless AnkiWeb Manual Sync Worker (`anki` official Rust-backed Python wheel).
Strictly invoked on explicit user button click (NEVER background/automatic).
Reads JSON parameters from stdin so credentials and hkey never appear in process argv.
"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path


def emit(payload: dict) -> None:
    sys.stdout.write("\n__ANKIWEB_JSON__:" + json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def emit_progress(phase: str, checked: int = 0, added: int = 0, removed: int = 0) -> None:
    sys.stdout.write(
        "\n__ANKIWEB_PROGRESS__:"
        + json.dumps(
            {"phase": phase, "checked": checked, "added": added, "removed": removed},
            ensure_ascii=False,
        )
        + "\n"
    )
    sys.stdout.flush()


def wait_for_media_sync(col, auth, label: str, max_wait_sec: int = 1500) -> str:
    """
    `col.sync_media(auth)` starts background media synchronization in Anki's Rust core.
    Wait until `col.media_sync_status().active` is False before exporting or closing.
    Never throws fatally so collection decks/cards still import even if media sync hits rate-limits.
    """
    try:
        emit_progress(f"{label}...")
        st0 = col.media_sync_status()
        if not bool(getattr(st0, "active", False)):
            col.sync_media(auth)
        started = time.monotonic()
        last_key = (-1, -1, -1)
        last_emit = started

        while time.monotonic() - started < max_wait_sec:
            st = col.media_sync_status()
            active = bool(getattr(st, "active", False))
            prog = getattr(st, "progress", None)
            checked = int(getattr(prog, "checked", 0) or 0) if prog is not None else 0
            added = int(getattr(prog, "added", 0) or 0) if prog is not None else 0
            removed = int(getattr(prog, "removed", 0) or 0) if prog is not None else 0

            now = time.monotonic()
            key = (checked, added, removed)
            if key != last_key or now - last_emit >= 2.0:
                last_key = key
                last_emit = now
                detail = f"{label}: verificados {checked}"
                if added:
                    detail += f", baixados/enviados {added}"
                if removed:
                    detail += f", removidos {removed}"
                emit_progress(detail, checked=checked, added=added, removed=removed)

            if not active:
                break
            time.sleep(0.4)
        return ""
    except Exception as exc:
        emit_progress(f"Aviso na sincronização de mídias: {exc}")
        return str(exc)


def main() -> int:
    try:
        raw = sys.stdin.read()
        req = json.loads(raw or "{}")
    except Exception as exc:
        emit({"ok": False, "error": f"Payload JSON inválido: {exc}"})
        return 1

    try:
        from anki.collection import (
            Collection,
            ExportAnkiPackageOptions,
            ImportAnkiPackageOptions,
            ImportAnkiPackageRequest,
        )
        from anki.import_export_pb2 import ImportAnkiPackageUpdateCondition
        from anki.sync import SyncAuth, SyncOutput
    except Exception as exc:
        emit({"ok": False, "error": f"Biblioteca oficial Anki indisponível no servidor: {exc}"})
        return 1

    update_always = getattr(
        ImportAnkiPackageUpdateCondition,
        "IMPORT_ANKI_PACKAGE_UPDATE_CONDITION_ALWAYS",
        getattr(ImportAnkiPackageUpdateCondition, "ALWAYS", 1),
    )

    action = req.get("action", "")
    staging_dir = Path(req.get("stagingDir") or tempfile.mkdtemp(prefix="omusubi-ankiweb-"))
    staging_dir.mkdir(parents=True, exist_ok=True)
    col_path = staging_dir / "collection.anki2"

    try:
        if action == "login":
            username = str(req.get("username") or "").strip()
            password = str(req.get("password") or "")
            if not username or not password:
                emit({"ok": False, "error": "Informe e-mail e senha do AnkiWeb."})
                return 1

            with tempfile.TemporaryDirectory(prefix="ankiweb-login-") as tmp:
                tmp_col = Collection(os.path.join(tmp, "login.anki2"))
                try:
                    auth = tmp_col.sync_login(username=username, password=password, endpoint=None)
                finally:
                    tmp_col.close()

            emit({
                "ok": True,
                "hkey": auth.hkey,
                "endpoint": getattr(auth, "endpoint", "") or "",
            })
            return 0

        hkey = str(req.get("hkey") or "").strip()
        endpoint = str(req.get("endpoint") or "").strip() or None
        if not hkey:
            emit({"ok": False, "error": "Sessão AnkiWeb inválida. Reconecte sua conta."})
            return 1

        auth = SyncAuth(hkey=hkey, endpoint=endpoint) if endpoint else SyncAuth(hkey=hkey)

        if action == "pull":
            col = Collection(str(col_path))
            closed = False
            media_warning = ""
            try:
                emit_progress("Sincronizando coleção e agendamentos com o AnkiWeb...")
                out = col.sync_collection(auth, False)
                if getattr(out, "new_endpoint", ""):
                    endpoint = out.new_endpoint
                    auth = SyncAuth(hkey=hkey, endpoint=endpoint)

                req_flag = getattr(out, "required", SyncOutput.NO_CHANGES)
                if req_flag in (
                    SyncOutput.FULL_DOWNLOAD,
                    SyncOutput.FULL_SYNC,
                ):
                    emit_progress("Baixando base completa do AnkiWeb...")
                    server_usn = getattr(out, "server_media_usn", None)
                    col.close()
                    closed = True
                    col = Collection(str(col_path))
                    closed = False
                    col.full_upload_or_download(
                        auth=auth,
                        server_usn=server_usn,
                        upload=False,
                    )
                    col.close()
                    closed = True
                    col = Collection(str(col_path))
                    closed = False
                    out2 = col.sync_collection(auth, False)
                    if getattr(out2, "new_endpoint", ""):
                        endpoint = out2.new_endpoint
                        auth = SyncAuth(hkey=hkey, endpoint=endpoint)

                media_warning = wait_for_media_sync(col, auth, "Baixando áudios e imagens do AnkiWeb")

                emit_progress("Preparando pacote de notas e baralhos sincronizados...")
                out_apkg = staging_dir / "ankiweb_pull.apkg"
                if out_apkg.exists():
                    out_apkg.unlink()

                col.export_anki_package(
                    out_path=str(out_apkg),
                    options=ExportAnkiPackageOptions(with_scheduling=True, with_media=False),
                    limit=None,
                )
            finally:
                if not closed:
                    col.close()

            emit({
                "ok": True,
                "apkgPath": str(out_apkg),
                "mediaDir": str(staging_dir / "collection.media"),
                "mediaWarning": media_warning,
                "newEndpoint": endpoint or "",
            })
            return 0

        if action == "push":
            apkg_path = str(req.get("apkgPath") or "")
            if not apkg_path or not os.path.exists(apkg_path):
                emit({"ok": False, "error": "Pacote local para envio não encontrado."})
                return 1

            # Import current Omusubi export into staging Anki collection
            col = Collection(str(col_path))
            closed = False
            try:
                # First pull metadata if collection is brand-new so USN aligns when possible
                try:
                    pre = col.sync_collection(auth, False)
                    if getattr(pre, "new_endpoint", ""):
                        endpoint = pre.new_endpoint
                        auth = SyncAuth(hkey=hkey, endpoint=endpoint)
                except Exception:
                    pass

                col.import_anki_package(
                    ImportAnkiPackageRequest(
                        package_path=apkg_path,
                        options=ImportAnkiPackageOptions(
                            merge_notetypes=True,
                            update_notes=update_always,
                            update_notetypes=update_always,
                            with_scheduling=True,
                            with_deck_configs=True,
                        ),
                    )
                )

                out = col.sync_collection(auth, False)
                if getattr(out, "new_endpoint", ""):
                    endpoint = out.new_endpoint
                    auth = SyncAuth(hkey=hkey, endpoint=endpoint)

                req_flag = getattr(out, "required", SyncOutput.NO_CHANGES)
                if req_flag in (SyncOutput.FULL_UPLOAD, SyncOutput.FULL_SYNC) or bool(
                    req.get("forceFull")
                ):
                    server_usn = getattr(out, "server_media_usn", None)
                    col.close()
                    closed = True
                    col = Collection(str(col_path))
                    closed = False
                    col.full_upload_or_download(
                        auth=auth,
                        server_usn=server_usn,
                        upload=True,
                    )
                    col.close()
                    closed = True
                    col = Collection(str(col_path))
                    closed = False
                    out2 = col.sync_collection(auth, False)
                    if getattr(out2, "new_endpoint", ""):
                        endpoint = out2.new_endpoint
                        auth = SyncAuth(hkey=hkey, endpoint=endpoint)

                wait_for_media_sync(col, auth, "Enviando mídias para o AnkiWeb")
            finally:
                if not closed:
                    col.close()

            emit({
                "ok": True,
                "newEndpoint": endpoint or "",
            })
            return 0

        emit({"ok": False, "error": f"Ação desconhecida: {action}"})
        return 1
    except Exception as exc:
        msg = str(exc)
        if "authFailed" in msg or "invalid" in msg.lower() or "401" in msg or "403" in msg:
            emit({"ok": False, "error": "Usuário ou senha do AnkiWeb inválidos."})
        else:
            emit({"ok": False, "error": f"Falha na comunicação com o AnkiWeb: {msg}"})
        return 1


if __name__ == "__main__":
    sys.exit(main())
