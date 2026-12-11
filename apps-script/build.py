"""Build Index.html (the file pasted into Apps Script) from src/Index.readable.html.

Apps Script's HtmlService alters some inline JavaScript on its way to the
browser, which caused syntax errors. The built file carries the page script as
base64 text (letters, digits, + / =) and unpacks it in the browser, so the code
arrives byte-for-byte as written. Edit src/Index.readable.html, then run:
    python3 build.py
"""
import base64, os, re
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, 'src', 'Index.readable.html'), encoding='utf-8').read()

# Pull out the head helper script and the main script.
head_re = re.compile(r'<script>(new MutationObserver\(.*?)</script>', re.S)
head_js = head_re.search(src).group(1)
src = head_re.sub('', src, count=1)
i = src.index('<script>\n{')
j = src.index('</script>', i)
main_js = src[i + len('<script>'):j]
js = head_js + '\n' + main_js
assert all(ord(c) < 128 for c in js), 'page script must be ASCII'

b64 = base64.b64encode(js.encode('ascii')).decode('ascii')
lines = ",\n".join("'" + b64[k:k + 100] + "'" for k in range(0, len(b64), 100))
loader = ("<script>\n(function(){var b=[\n" + lines + "\n].join('');"
          "var s=document.createElement('script');s.text=atob(b);document.body.appendChild(s);})();\n</script>")
out = src[:i] + loader + src[j + len('</script>'):]
assert all(ord(c) < 128 for c in out)
open(os.path.join(here, 'Index.html'), 'w', encoding='ascii').write(out)
print('Index.html written:', len(out), 'characters, longest line', max(map(len, out.split('\n'))))
