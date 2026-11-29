import sys
from pathlib import Path

path = Path(sys.argv[1])
data = path.read_bytes()
old = b'auth_base'
new = b'auth_user'
count = data.count(old)
if count:
    path.write_bytes(data.replace(old, new))
print(f'auth_base->auth_user replacements={count}')
