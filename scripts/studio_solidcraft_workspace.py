"""Versioned project workspace data; geometry remains owned by the part script."""
import hashlib
import json
import os
from pathlib import Path
import tempfile

LIMIT = 8 * 1024 * 1024


def location(document, files):
    from cad.edit import service
    script = service.script_for(document)
    if script is None:
        raise ValueError('The workspace has no source script.')
    script = script.resolve()
    root = service.project_root(script).resolve()
    script.relative_to(root)
    if not files or any(service._hash_inside(root, name) != digest for name, digest in files.items()):
        raise ValueError('The source changed before saving workspace data.')
    path = script.with_suffix('.solidcraft.json')
    if path.is_symlink():
        raise ValueError('Workspace files cannot be symbolic links.')
    return script, path


def read(path):
    if not path.exists():
        return None, None
    raw = path.read_bytes()
    if len(raw) > LIMIT:
        raise ValueError('Workspace data exceeds the supported size.')
    value = json.loads(raw)
    if value.get('format') != 'studio-solidcraft-workspace/1':
        raise ValueError('Unsupported workspace file version.')
    return hashlib.sha256(raw).hexdigest(), value


def state(document, files):
    script, path = location(document, files)
    revision, value = read(path)
    return {'revision': revision, 'sourceFiles': files, 'workspace': value.get('workspace') if value else None,
            'path': str(path), 'sourceMatches': value is None or value.get('sourceFiles') == files}


def save(document, files, revision, workspace):
    _, path = location(document, files)
    # Serialize the compare-and-replace across independently running plugin hosts.
    with path.with_name('.' + path.name + '.lock').open('a+b') as lock:
        if os.name == 'nt':
            import msvcrt
            lock.seek(0)
            if not lock.read(1):
                lock.write(b'0')
                lock.flush()
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            return _save(document, files, revision, workspace)
        finally:
            if os.name == 'nt':
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(lock, fcntl.LOCK_UN)


def _save(document, files, revision, workspace):
    script, path = location(document, files)
    if not isinstance(workspace, dict) or set(workspace) - {'drawings', 'assembly'}:
        raise ValueError('Only drawings and assembly workspace metadata may be saved.')
    if not isinstance(workspace.get('drawings', []), list):
        raise ValueError('Drawings must be a list.')
    if 'assembly' in workspace and not isinstance(workspace['assembly'], dict):
        raise ValueError('Assembly metadata must be an object.')
    # Metadata is explicit: never accept a second native solid/history as source truth.
    if 'assembly' in workspace and set(workspace['assembly']) - {'components', 'occurrences', 'mates', 'sourceDocuments'}:
        raise ValueError('Assembly workspace metadata cannot replace source geometry.')
    current, _ = read(path)
    if current != revision:
        raise ValueError('The workspace changed in another editor. Reload before saving.')
    value = {'format': 'studio-solidcraft-workspace/1', 'source': script.name, 'sourceFiles': files, 'workspace': workspace}
    raw = json.dumps(value, indent=2, allow_nan=False).encode() + b'\n'
    if len(raw) > LIMIT:
        raise ValueError('Workspace data exceeds the supported size.')
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.solidcraft-', delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        location(document, files)
        if read(path)[0] != revision:
            raise ValueError('The workspace changed while saving.')
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return state(document, files)


def export_targets(document, files):
    """Only files Studio exports beside this source, never imported or linked geometry."""
    from cad.edit import service
    script, _ = location(document, files)
    root = service.project_root(script).resolve()
    destinations = []
    for suffix in ('.step', '.stl', '.3mf'):
        path = script.with_suffix(suffix)
        if path.is_symlink():
            continue
        if path.is_file():
            destinations.append(path.relative_to(root).as_posix())
    return {'cwd': str(root), 'source': document, 'destinations': destinations}
