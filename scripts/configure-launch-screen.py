#!/usr/bin/env python3
"""Install and verify the existing Juluo brand in the native launch screen."""
import json
import hashlib
import plistlib
from pathlib import Path
import shutil
import sys
from xml.sax.saxutils import escape

IMAGE = 'JuluoLaunchLogo.png'


def configure(project, manifest, logo):
    app = project / 'HBuilder-Hello'
    name = json.loads(manifest.read_text(encoding='utf-8'))['name']
    if not name or not logo.is_file():
        raise ValueError('missing launch brand name or image')
    boards = list(app.rglob('LaunchScreen*.storyboard'))
    if not boards:
        raise ValueError('missing native launch storyboard')
    for board in boards:
        text = board.read_text(encoding='utf-8')
        text = text.replace('HBuilder Hello', escape(name, {'"': '&quot;'}))
        for old in ['dclogo.png', 'app.png', 'app']:
            for attribute in ['image', 'name']:
                text = text.replace(f'{attribute}="{old}"', f'{attribute}="{IMAGE}"')
        if IMAGE not in text or 'HBuilder Hello' in text or 'dclogo' in text:
            raise ValueError(f'unrecognized launch storyboard: {board.name}')
        board.write_text(text, encoding='utf-8')
    for strings in app.rglob('LaunchScreen*.strings'):
        text = strings.read_text(encoding='utf-8-sig')
        text = text.replace('${APPNAME}', name).replace('HBuilder Hello', name)
        strings.write_text(text, encoding='utf-8')
    shutil.copyfile(logo, app / IMAGE)


def contains(data, value):
    return any(value.encode(encoding) in data for encoding in ['utf-8', 'utf-16-le', 'utf-16-be'])


def validate_app(app, manifest, logo):
    name = json.loads(manifest.read_text(encoding='utf-8'))['name']
    for board_name in ['LaunchScreen', 'LaunchScreenAD']:
        boards = list(app.rglob(f'{board_name}.storyboardc'))
        if not boards:
            raise ValueError(f'missing compiled launch storyboard: {board_name}')
        for board in boards:
            data = b'\0'.join(nib.read_bytes() for nib in board.rglob('*.nib'))
            if contains(data, 'HBuilder Hello') or contains(data, 'dclogo') or contains(data, '${APPNAME}'):
                raise ValueError(f'sample launch content remains: {board_name}')
            if not contains(data, IMAGE) or not contains(data, name):
                raise ValueError(f'missing launch brand in compiled storyboard: {board_name}')
    for strings in app.rglob('LaunchScreen*.strings'):
        data = strings.read_bytes()
        if contains(data, 'HBuilder Hello') or contains(data, '${APPNAME}'):
            raise ValueError('sample launch localization remains')
    image = app / IMAGE
    if not image.is_file() or hashlib.sha256(image.read_bytes()).digest() != hashlib.sha256(logo.read_bytes()).digest():
        raise ValueError('launch image does not match the approved brand asset')
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    if info.get('UILaunchStoryboardName') != 'LaunchScreen':
        raise ValueError('launch storyboard selection is not LaunchScreen')


if __name__ == '__main__':
    try:
        modes = {'--configure': configure, '--validate-app': validate_app}
        if len(sys.argv) != 5 or sys.argv[1] not in modes:
            raise ValueError('usage: --configure PROJECT MANIFEST LOGO | --validate-app APP MANIFEST LOGO')
        modes[sys.argv[1]](*(Path(arg) for arg in sys.argv[2:]))
        print('native launch brand verified' if sys.argv[1] == '--validate-app' else 'native launch brand configured')
    except (ValueError, OSError, KeyError) as error:
        sys.exit(str(error))
