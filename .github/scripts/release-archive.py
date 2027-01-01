#!/usr/bin/env python3
"""Deterministic POSIX archive for a sealed local release bundle."""
import argparse
import gzip
import hashlib
import os
import stat
import tarfile
import zipfile
import shutil
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath


def clean_name(name):
    p = PurePosixPath(name)
    if p.is_absolute() or any(x in ('.', '..', '.git', '.lab-dev', '.DS_Store', '.env') or x.startswith('._') for x in p.parts):
        raise ValueError(f'Unsafe archive member: {name}')
    if '\\' in name or ':' in name or any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise ValueError(f'Unsafe archive member: {name}')
    return p


def members(bundle):
    paths = [bundle, *sorted(bundle.rglob('*'), key=lambda p: p.relative_to(bundle.parent).as_posix())]
    for path in paths:
        clean_name(path.relative_to(bundle.parent).as_posix())
        mode = path.lstat().st_mode
        if not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
            raise ValueError(f'Unexpected bundle member: {path.name}')
    return paths


def pack(bundle, archive, epoch):
    if archive.exists():
        raise FileExistsError(archive)
    paths = members(bundle)
    if archive.suffix == '.zip':
        ziptime = datetime.fromtimestamp(epoch, timezone.utc).timetuple()[:6]
        if not 1980 <= ziptime[0] <= 2107:
            raise ValueError('Source timestamp outside ZIP range')
        with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for path in paths:
                isdir = path.is_dir()
                member = path.relative_to(bundle.parent).as_posix() + ('/' if isdir else '')
                info = zipfile.ZipInfo(member, date_time=ziptime)
                info.create_system = 3
                info.external_attr = ((stat.S_IFDIR | 0o755) << 16 | 0x10) if isdir else ((stat.S_IFREG | 0o644) << 16)
                info.compress_type = zipfile.ZIP_DEFLATED
                if isdir:
                    z.writestr(info, b'')
                else:
                    with path.open('rb') as src, z.open(info, 'w') as dst:
                        shutil.copyfileobj(src, dst)
        return
    with archive.open('xb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0, compresslevel=9) as gz:
        with tarfile.open(fileobj=gz, mode='w|', format=tarfile.PAX_FORMAT) as tar:
            for path in paths:
                info = tar.gettarinfo(str(path), arcname=path.relative_to(bundle.parent).as_posix())
                info.uid = info.gid = 0
                info.uname = info.gname = ''
                info.mtime = epoch
                info.pax_headers = {}
                # Preserve intended POSIX executability, but normalize the owner/group bits.
                info.mode = 0o755 if info.isdir() or info.mode & 0o111 else 0o644
                if info.isfile():
                    with path.open('rb') as f:
                        tar.addfile(info, f)
                else:
                    tar.addfile(info)


def unpack(archive, dest, name):
    dest.mkdir(parents=True, exist_ok=False)
    if archive.suffix == '.zip':
        with zipfile.ZipFile(archive) as z:
            seen = set()
            for member in z.infolist():
                p = clean_name(member.filename)
                mode = member.external_attr >> 16
                if not p.parts or p.parts[0] != name or member.filename in seen or not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
                    raise ValueError(f'Unexpected archive member: {member.filename}')
                seen.add(member.filename)
            if z.testzip() is not None:
                raise ValueError('ZIP member checksum mismatch')
            z.extractall(dest)
        return
    with tarfile.open(archive, 'r:gz') as tar:
        seen = set()
        for member in tar.getmembers():
            p = clean_name(member.name)
            if not p.parts or p.parts[0] != name or member.name in seen or not (member.isdir() or member.isfile()):
                raise ValueError(f'Unexpected archive member: {member.name}')
            seen.add(member.name)
        # Every member is a unique relative regular file/directory under a new dest.
        tar.extractall(dest)



def stream_sha256(stream):
    digest = hashlib.sha256()
    while True:
        data = stream.read(1024 * 1024)
        if not data:
            return digest.hexdigest()
        digest.update(data)


def export_source(archive, source, commit):
    """Extract exact git archive names through Unicode-native paths on every OS."""
    if not source.is_dir() or any(source.iterdir()):
        raise ValueError('Source destination must be a fresh empty directory')
    with tarfile.open(archive, 'r:') as tar:
        if tar.pax_headers.get('comment') != commit:
            raise ValueError('Git archive commit comment does not match candidate SHA')
        seen = set()
        for member in tar.getmembers():
            path = clean_name(member.name)
            key = path.as_posix().casefold()
            if not path.parts or key in seen or any('roadmap' in x.casefold() for x in path.parts) or not (member.isdir() or member.isfile()):
                raise ValueError(f'Unexpected source archive member: {member.name}')
            seen.add(key)
        for member in tar.getmembers():
            path = source.joinpath(*clean_name(member.name).parts)
            if member.isdir():
                path.mkdir(parents=True, exist_ok=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as original, path.open('xb') as current:
                    shutil.copyfileobj(original, current)
                if os.name != 'nt':
                    path.chmod(0o755 if member.mode & 0o111 else 0o644)
    verify_source(archive, source, commit)


def verify_source(archive, source, commit):
    """The exported checkout is byte-for-byte its immutable git archive.
    Only runner-installed node_modules is outside the tracked source set.
    """
    expected = set()
    with tarfile.open(archive, 'r:') as tar:
        if tar.pax_headers.get('comment') != commit:
            raise ValueError('Git archive commit comment does not match candidate SHA')
        for member in tar.getmembers():
            p = clean_name(member.name)
            if any('roadmap' in x.casefold() for x in p.parts):
                raise ValueError('Roadmap must not be included in a release')
            if member.isdir():
                continue
            if not member.isfile() or p in expected:
                raise ValueError(f'Unexpected source archive member: {member.name}')
            expected.add(p)
            local = source.joinpath(*p.parts)
            if not local.is_file() or local.is_symlink():
                raise ValueError(f'Source member missing or not a regular file: {member.name}')
            with tar.extractfile(member) as original, local.open('rb') as current:
                if stream_sha256(original) != stream_sha256(current):
                    raise ValueError(f'Source file changed after git archive: {member.name}')
    actual = set()
    for directory, dirs, files in os.walk(source):
        if Path(directory) == source and 'node_modules' in dirs:
            dirs.remove('node_modules')
        for name in files:
            path = Path(directory) / name
            p = clean_name(path.relative_to(source).as_posix())
            if path.is_symlink():
                raise ValueError(f'Unexpected symlink in source: {p}')
            actual.add(p)
        for name in dirs:
            if (Path(directory) / name).is_symlink():
                raise ValueError('Unexpected directory symlink in source')
    if actual != expected:
        raise ValueError('Tracked files in source archive and exported checkout differ')

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='command', required=True)
    create = sub.add_parser('pack')
    create.add_argument('bundle', type=Path)
    create.add_argument('archive', type=Path)
    create.add_argument('epoch', type=int)
    extract = sub.add_parser('unpack')
    extract.add_argument('archive', type=Path)
    extract.add_argument('destination', type=Path)
    extract.add_argument('name')
    verify = sub.add_parser('verify-source')
    verify.add_argument('archive', type=Path)
    verify.add_argument('source', type=Path)
    verify.add_argument('commit')
    export = sub.add_parser('export-source')
    export.add_argument('archive', type=Path)
    export.add_argument('source', type=Path)
    export.add_argument('commit')
    a = ap.parse_args()
    if a.command == 'verify-source':
        verify_source(a.archive, a.source, a.commit)
    elif a.command == 'export-source':
        export_source(a.archive, a.source, a.commit)
    elif a.command == 'pack':
        pack(a.bundle, a.archive, a.epoch)
    else:
        unpack(a.archive, a.destination, a.name)
