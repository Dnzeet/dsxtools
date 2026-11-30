#!/usr/bin/env python3
"""Copy the CDN scripts, stylesheets and web fonts that index.html uses into
<assets>/vendor and point index.html at the local copies, so the app works
without a network connection.

Usage: make_offline.py <assets dir>

A download that fails is skipped and the original URL stays in place.
"""
import hashlib
import os
import re
import sys
import urllib.parse
import urllib.request

UA = ('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/124.0.0.0 Mobile Safari/537.36')
SKIP = ('googletagmanager.com', 'google-analytics.com', 'the.al')

TAG_RE = re.compile(r'<(script|link)\b[^>]*>', re.I)
ATTR_RE = re.compile(r'([a-zA-Z:-]+)\s*=\s*"([^"]*)"')
CSS_URL_RE = re.compile(r'url\(\s*([\'"]?)([^\'")]+)\1\s*\)')


def fetch(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()
    except Exception as exc:  # network trouble must not break the build
        print(f'  skip {url}: {exc}')
        return None


def local_name(url):
    path = urllib.parse.urlparse(url).path
    base = os.path.basename(path) or 'file'
    base = re.sub(r'[^A-Za-z0-9._-]', '_', base)
    return f'{hashlib.sha1(url.encode()).hexdigest()[:8]}-{base}'


def save(vendor, name, data):
    with open(os.path.join(vendor, name), 'wb') as f:
        f.write(data)


def bundle_css(url, data, vendor):
    """Download what a stylesheet references and rewrite its url(...) entries."""
    text = data.decode('utf-8', 'replace')

    def swap(m):
        ref = m.group(2).strip()
        if ref.startswith('data:') or ref.startswith('#'):
            return m.group(0)
        absolute = urllib.parse.urljoin(url, ref)
        name = local_name(absolute.split('#')[0].split('?')[0])
        if not os.path.exists(os.path.join(vendor, name)):
            blob = fetch(absolute)
            if blob is None:
                return m.group(0)
            save(vendor, name, blob)
        return f'url({name})'

    return CSS_URL_RE.sub(swap, text).encode('utf-8')


def main(assets):
    index = os.path.join(assets, 'index.html')
    vendor = os.path.join(assets, 'vendor')
    os.makedirs(vendor, exist_ok=True)
    html = open(index, encoding='utf-8').read()

    done = 0
    for tag in TAG_RE.finditer(html):
        text = tag.group(0)
        attrs = dict((k.lower(), v) for k, v in ATTR_RE.findall(text))
        if tag.group(1).lower() == 'script':
            url = attrs.get('src', '')
            is_css = False
        else:
            if 'stylesheet' not in attrs.get('rel', '').lower():
                continue
            url = attrs.get('href', '')
            is_css = True
        if not url.startswith('http') or any(s in url for s in SKIP):
            continue
        print(f'bundle {url}')
        data = fetch(url)
        if data is None:
            continue
        name = local_name(url)
        if is_css:
            if url.startswith('https://fonts.googleapis.com'):
                name = local_name(url) + '.css'
            data = bundle_css(url, data, vendor)
        save(vendor, name, data)
        html = html.replace(url, f'vendor/{name}')
        done += 1

    open(index, 'w', encoding='utf-8').write(html)
    print(f'{done} file(s) bundled into {vendor}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
