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
BUILD = '5'
def fnv(t):
    h = 0x811c9dc5
    for ch in t:
        h ^= ord(ch); h = (h * 0x01000193) & 0xffffffff
    return h
loader = ("<script>\n(function(){var b=[\n" + lines + "\n].join('');"
          "function fnv(t){var h=0x811c9dc5;for(var i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h}"
          "if(b.length!==%d||fnv(b)!==%d){window.__aisaFail('The page code was changed while it was being copied (expected %d characters, found '+b.length+'). Please copy Index.html again.');return}"
          "window.__aisaSrc=atob(b);var s=document.createElement('script');s.text=window.__aisaSrc;document.body.appendChild(s);})();\n</script>"
          ) % (len(b64), fnv(b64), len(b64))
banner = ("<script>window.__aisaFail=function(m){var d=document.getElementById('jsErr');if(!d){d=document.createElement('div');d.id='jsErr';"
          "d.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99;background:#c0392b;color:#fff;padding:10px 16px;font:14px/1.4 sans-serif;white-space:pre-wrap';"
          "(document.body||document.documentElement).appendChild(d)}d.textContent='Build " + BUILD + " - '+m+'  Please send a screenshot of this message.'};"
          "window.addEventListener('error',function(e){var t='';try{if(window.__aisaSrc&&e.lineno)t=' | code: '+window.__aisaSrc.split('\\n')[e.lineno-1].slice(Math.max(0,(e.colno||1)-60),(e.colno||1)+60)}catch(x){}"
          "window.__aisaFail('Page error: '+e.message+' (line '+e.lineno+':'+e.colno+', '+String(e.filename||'').slice(-40)+')'+t)});</script>\n")
out = src[:i] + loader + src[j + len('</script>'):]
out = re.sub(r"<script>window.addEventListener\('error'.*?</script>\n", lambda m: banner, out, count=1, flags=re.S)
assert 'Build ' + BUILD in out
out = out.replace('<span id="who" class="who"></span>', '<span id="who" class="who"></span><span class="who" style="margin-left:12px;opacity:.6">Build ' + BUILD + '</span>', 1)
assert all(ord(c) < 128 for c in out)
open(os.path.join(here, 'Index.html'), 'w', encoding='ascii').write(out)
print('Index.html written:', len(out), 'characters, longest line', max(map(len, out.split('\n'))))
