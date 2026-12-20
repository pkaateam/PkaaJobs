"""Build isolated offline staging assets from a Git commit. Never publish the checkout."""
from pathlib import Path
import hashlib, json, re, subprocess, sys, tempfile

ASSETS = ('index.html','_headers','manifest.webmanifest','apple-touch-icon.png',
          'pkaajobs-app-icon.svg','pkaajobs-maskable-icon.svg')

def git(*args):
    return subprocess.check_output(['git', *args])

def build(ref, dest):
    sha = git('rev-parse','--verify',ref+'^{commit}').decode().strip()
    files = {f:git('show',sha+':'+f) for f in ASSETS}
    html = files['index.html'].decode()
    # Only include the reviewed browser modules when the snapshot uses them.
    for module, dependencies in (
        ('client/vacancy-submission-idempotency.mjs', ()),
        ('client/pkaateam-cv-import.mjs', ('integrations/pkaateam/handoff-v1.mjs',)),
    ):
        if './' + module in html:
            for path in (module, *dependencies):
                files[path] = git('show', sha+':'+path)
    html, hosts = re.subn(r'[a-z0-9]{20}\.supabase\.co','offline.invalid',html)
    html, keys = re.subn(r'sb_publishable_[A-Za-z0-9_-]{20,}','',html)
    if not hosts or not keys or '<head>' not in html:
        raise ValueError('Review changed hosted configuration before packaging')
    policy = "connect-src 'none'; frame-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; worker-src 'none'"
    html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="'+policy+'">',1)
    html = re.sub(r'<body\b[^>]*>',lambda m:m[0]+'<aside role="status">Offline staging · synthetic examples only · account services disabled</aside>',html,count=1)
    files['index.html'] = html.encode()
    files['_headers'] += ('\n/*\n  Content-Security-Policy: '+policy+'\n  Cache-Control: no-store\n').encode()
    for data in files.values():
        if re.search(rb'[a-z0-9]{20}\.supabase\.co|sb_(?:publishable|secret)_[\w-]{20,}|service_role_key\s*=',data,re.I):
            raise ValueError('Unexpected hosted configuration')
    total = sum(map(len,files.values()))
    if total > 5*1024**2:
        raise ValueError('Offline staging exceeds 5 MiB engineering budget')
    dest.mkdir()
    for name,data in files.items():
        (dest/name).parent.mkdir(parents=True, exist_ok=True)
        (dest/name).write_bytes(data)
    manifest = dict(commit=sha,bytes=total,sha256={f:hashlib.sha256(v).hexdigest() for f,v in files.items()})
    (dest/'manifest.json').write_text(json.dumps(manifest,indent=2))
    return manifest

if __name__ == '__main__':
    if sys.argv[1:] == ['--drill']:
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            old=build('6907e261cef238efa49e8d1370f71e9d1fbaf45e',root/'previous')
            new=build('HEAD',root/'candidate')
            live=root/'current'
            for name,expected in [('previous',old),('candidate',new),('previous',old)]:
                link=root/'next'
                link.symlink_to(name)
                link.replace(live)
                if any(hashlib.sha256((live/f).read_bytes()).hexdigest()!=h for f,h in expected['sha256'].items()):
                    raise RuntimeError('Staging rollback mismatch')
            print('Verified offline build and rollback',new['commit'],new['bytes'])
    else:
        print(build('HEAD',Path(sys.argv[1]))['bytes'])
