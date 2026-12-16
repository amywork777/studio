"""Session-local, hash-scoped reversible source transactions for native undo/redo.

Never writes files. Returned splices pass the edit service's hash check and
candidate validation. An agent edit invalidates the journal instead of being
replaced by an old native snapshot.
"""
import json
import uuid
import builtins

# Script tracing unloads helper modules. Keep only bounded data in the process
# runtime so a successful edit does not erase its own undo transaction.
_STATE_KEY = '_studio_solidcraft_source_history_v1'
if not hasattr(builtins, _STATE_KEY):
    setattr(builtins, _STATE_KEY, ({}, {}))
_JOURNALS, _PENDING = getattr(builtins, _STATE_KEY)
_LIMIT = 64


def _document(value):
    from studio_solidcraft_changes import semantic
    return semantic(json.loads(value) if isinstance(value, str) else value)


def begin(document, trace, before, after):
    from cad.edit import commands
    from studio_solidcraft_changes import equivalent
    from studio_solidcraft_workspace import location
    script, _ = location(document, trace['files'])
    key = str(script)
    source = script.read_text(encoding='utf-8')
    a, b = _document(before), _document(after)
    while key not in _JOURNALS and len(_JOURNALS) >= 8:
        _JOURNALS.pop(next(iter(_JOURNALS)))
    journal = _JOURNALS.setdefault(key, {'entries': [], 'cursor': 0, 'files': trace['files']})
    if journal['files'] != trace['files']:
        journal = _JOURNALS[key] = {'entries': [], 'cursor': 0, 'files': trace['files']}
    token = uuid.uuid4().hex
    pending = {'key': key, 'source': source, 'files': trace['files'], 'before': a, 'after': b}
    cursor, entries = journal['cursor'], journal['entries']
    for index, direction in ((cursor-1, -1), (cursor, 1)):
        if not 0 <= index < len(entries):
            continue
        entry = entries[index]
        old, new = ('after', 'before') if direction < 0 else ('before', 'after')
        if source == entry[old+'Source'] and equivalent(a, entry[old]) and equivalent(b, entry[new]):
            pending['direction'] = direction
            pending['target'] = entry[new+'Source']
            from cad.edit import service
            root = service.project_root(script).resolve()
            change = {'native_splice': {'file': script.relative_to(root).as_posix(),
                                       'hunks': commands.hunks(source, pending['target'])}}
            break
    else:
        change = None
    _PENDING[token] = pending
    while len(_PENDING) > _LIMIT:
        _PENDING.pop(next(iter(_PENDING)))
    return {'token': token, **({'change': change, 'note': 'Undid native edit in the source script.' if pending['direction'] < 0 else 'Redid native edit in the source script.'} if change else {})}


def commit(token, document, trace):
    from studio_solidcraft_workspace import location
    pending = _PENDING.pop(token, None)
    if not pending:
        return {'recorded': False}
    script, _ = location(document, trace['files'])
    if str(script) != pending['key']:
        raise ValueError('Native undo transaction belongs to another script.')
    journal = _JOURNALS[pending['key']]
    if journal['files'] != pending['files']:
        return {'recorded': False}
    source = script.read_text(encoding='utf-8')
    if 'direction' in pending:
        if source != pending['target']:
            _JOURNALS.pop(pending['key'], None)
            return {'recorded': False}
        journal['cursor'] += pending['direction']
    elif source != pending['source']:
        journal['entries'] = journal['entries'][:journal['cursor']]
        journal['entries'].append({'before': pending['before'], 'after': pending['after'],
                                   'beforeSource': pending['source'], 'afterSource': source})
        journal['entries'] = journal['entries'][-_LIMIT:]
        journal['cursor'] = len(journal['entries'])
    journal['files'] = trace['files']
    return {'recorded': True}
