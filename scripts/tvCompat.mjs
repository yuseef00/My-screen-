export const TV_POLYFILL_AND_BOOT_GUARD_SCRIPT = `<script>(function(){
var g=typeof globalThis!=="undefined"?globalThis:(typeof window!=="undefined"?window:this);
if(typeof globalThis==="undefined"){try{Object.defineProperty(Object.prototype,"__magic__",{get:function(){return this},configurable:true});__magic__.globalThis=__magic__;delete Object.prototype.__magic__}catch(e){g.globalThis=g}}
if(typeof g.BigInt!=="function"){g.BigInt=function(v){var n=Number(v);return isFinite(n)?n:0};g.BigInt.asIntN=function(b,v){return Number(v)||0};g.BigInt.asUintN=function(b,v){return Number(v)||0}}
if(!Object.hasOwn){Object.hasOwn=function(o,p){return o!=null&&Object.prototype.hasOwnProperty.call(Object(o),p)}}
if(!Object.fromEntries){Object.fromEntries=function(it){var o={};var arr=Array.from(it);for(var i=0;i<arr.length;i++){var e=arr[i];if(e&&e.length>=1)o[e[0]]=e[1]}return o}}
if(!Array.prototype.includes){Array.prototype.includes=function(v,from){var len=this.length>>>0;var i=Math.max(0,from||0);for(;i<len;i++){if(this[i]===v||(v!==v&&this[i]!==this[i]))return true}return false}}
if(!String.prototype.includes){String.prototype.includes=function(s,p){return this.indexOf(s,p||0)!==-1}}
if(!Array.prototype.at){Array.prototype.at=function(n){var len=this.length>>>0;var k=Math.trunc(n)||0;if(k<0)k+=len;if(k<0||k>=len)return undefined;return this[k]}}
if(!String.prototype.at){String.prototype.at=function(n){var len=this.length;var k=Math.trunc(n)||0;if(k<0)k+=len;if(k<0||k>=len)return undefined;return this.charAt(k)}}
if(!String.prototype.replaceAll){String.prototype.replaceAll=function(s,r){if(s instanceof RegExp){if(!s.global)throw new TypeError("replaceAll called with non-global RegExp");return this.replace(s,r)}return this.split(String(s)).join(typeof r==="function"?String(r()):String(r))}}
if(!Array.prototype.flat){Array.prototype.flat=function(d){var depth=d===undefined?1:Number(d)||0;return(function f(arr,lv){var res=[];for(var i=0;i<arr.length;i++){if(i in arr){var v=arr[i];if(Array.isArray(v)&&lv>0){res=res.concat(f(v,lv-1))}else{res.push(v)}}}return res})(this,depth)}}
if(!Array.prototype.flatMap){Array.prototype.flatMap=function(cb,thisArg){return this.map(cb,thisArg).flat(1)}}
if(!Promise.allSettled){Promise.allSettled=function(ps){return Promise.all(Array.from(ps).map(function(p){return Promise.resolve(p).then(function(v){return{status:"fulfilled",value:v}},function(r){return{status:"rejected",reason:r}})}))}}
if(typeof queueMicrotask!=="function"){g.queueMicrotask=function(cb){Promise.resolve().then(cb).catch(function(e){setTimeout(function(){throw e},0)})}}
if(typeof g.crypto==="undefined"){g.crypto={}}
if(typeof g.crypto.randomUUID!=="function"){g.crypto.randomUUID=function(){return"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,function(c){var r=(Math.random()*16)|0;var v=c==="x"?r:(r&0x3)|0x8;return v.toString(16)})}}
if(typeof g.AbortController==="undefined"){g.AbortController=function(){this.signal={aborted:false,addEventListener:function(){},removeEventListener:function(){}};this.abort=function(){this.signal.aborted=true}}}
if(typeof g.ResizeObserver==="undefined"){g.ResizeObserver=function(){this.observe=function(){};this.unobserve=function(){};this.disconnect=function(){}}}
if(typeof g.IntersectionObserver==="undefined"){g.IntersectionObserver=function(){this.observe=function(){};this.unobserve=function(){};this.disconnect=function(){}}}
function showBootFallback(msg){try{var root=document.getElementById("root");if(!root||root.childNodes.length>0)return;var safe=String(msg||"يرجى إعادة المحاولة أو تحديث نظام التلفاز.").replace(/</g,"&lt;");root.innerHTML='<div dir="rtl" style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0E141A;color:#DDE3EC;font-family:sans-serif;text-align:center;"><div style="max-width:460px;width:100%;padding:28px;border-radius:20px;background:#1A2027;border:1px solid rgba(76,215,246,0.35);"><h1 style="margin:0 0 10px;font-size:22px;color:#4CD7F6;">تعذّر تشغيل شاشتي على هذه الشاشة</h1><p style="margin:0 0 18px;font-size:14px;color:#BCC9CD;line-height:1.6;">'+safe+'</p><button id="shashty-retry-btn" type="button" autofocus tabindex="0" onclick="location.reload()" style="padding:10px 26px;border-radius:999px;border:2px solid #4CD7F6;background:#06B6D4;color:#003640;font-weight:bold;font-size:15px;cursor:pointer;">إعادة المحاولة</button></div></div>';var b=document.getElementById("shashty-retry-btn");if(b&&b.focus)b.focus()}catch(e){}}
window.addEventListener("error",function(ev){var root=document.getElementById("root");if(root&&root.childNodes.length===0){showBootFallback(ev&&ev.message?String(ev.message):"حدث خطأ أثناء تحميل التطبيق")}});
window.addEventListener("unhandledrejection",function(ev){var root=document.getElementById("root");if(root&&root.childNodes.length===0){var reason=ev&&ev.reason&&ev.reason.message?ev.reason.message:(ev&&ev.reason?String(ev.reason):"");if(reason)showBootFallback(reason)}});
setTimeout(function(){var root=document.getElementById("root");if(root&&root.childNodes.length===0){showBootFallback("استغرق تشغيل الشاشة وقتاً أطول من المعتاد. اضغط إعادة المحاولة.")}},6500);
})();</script>`;

/**
 * Unwraps CSS `@layer <name> { ... }` blocks and removes `@layer a, b, c;` declarations
 * while keeping rules in exact source order so older Smart TV WebViews (Chromium < 99)
 * apply Tailwind CSS v4 styles without dropping utilities.
 */
export function flattenCssLayers(css) {
  let out = '';
  let i = 0;
  const n = css.length;

  const findBlockEnd = (startBraceIdx) => {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inComment = false;
    for (let k = startBraceIdx; k < n; k += 1) {
      const ch = css[k];
      const next = css[k + 1];
      if (inComment) {
        if (ch === '*' && next === '/') {
          inComment = false;
          k += 1;
        }
        continue;
      }
      if (inSingle) {
        if (ch === '\\') { k += 1; continue; }
        if (ch === "'") inSingle = false;
        continue;
      }
      if (inDouble) {
        if (ch === '\\') { k += 1; continue; }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (ch === '/' && next === '*') {
        inComment = true;
        k += 1;
        continue;
      }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === '"') { inDouble = true; continue; }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return k;
      }
    }
    return n - 1;
  };

  while (i < n) {
    if (css.startsWith('@layer', i) && (i === 0 || /[\s};]/.test(css[i - 1]))) {
      let j = i + 6;
      while (j < n && css[j] !== '{' && css[j] !== ';') {
        j += 1;
      }
      if (j < n && css[j] === ';') {
        i = j + 1;
        continue;
      }
      if (j < n && css[j] === '{') {
        const endBrace = findBlockEnd(j);
        const inner = css.slice(j + 1, endBrace);
        out += flattenCssLayers(inner);
        i = endBrace + 1;
        continue;
      }
    }
    out += css[i];
    i += 1;
  }

  return out;
}

/**
 * Rewrites built Vite index.html for packaged TV environments (Android TV APK & LG webOS IPK):
 * - Injects lightweight TV WebView polyfills & boot fallback before any external scripts
 * - Strips `crossorigin` attributes that trigger CORS failures under `file://`
 * - Converts module `<script type="module" ...>` tags into classic `<script defer ...>`
 *   placed right before `</body>` so scripts execute on `file://` and older TV WebViews.
 */
export function transformPackagedIndexHtml(html) {
  let result = html;

  if (!result.includes('showBootFallback')) {
    result = result.replace('<head>', `<head>\n    ${TV_POLYFILL_AND_BOOT_GUARD_SCRIPT}`);
  }

  // Strip crossorigin from Vite-emitted asset links (keep fonts.gstatic preconnect untouched or strip safely)
  result = result.replace(
    /<link\b([^>]*?)\s+crossorigin(?:="[^"]*")?([^>]*?)href="(\.\/assets\/[^"]+)"([^>]*)>/gi,
    '<link$1$2href="$3"$4>'
  );

  // Extract module scripts pointing to local bundle assets and move as classic deferred scripts before </body>
  const deferredScripts = [];
  result = result.replace(
    /<script\b([^>]*?)src="(\.\/assets\/[^"]+)"([^>]*)><\/script>\s*/gi,
    (_full, before, src, after) => {
      const cleanedAttrs = `${before} ${after}`
        .replace(/\btype\s*=\s*"module"/gi, '')
        .replace(/\bcrossorigin(?:="[^"]*")?/gi, '')
        .replace(/\bnomodule\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const attrPart = cleanedAttrs ? ` ${cleanedAttrs}` : '';
      deferredScripts.push(`<script defer${attrPart} src="${src}"></script>`);
      return '';
    }
  );

  if (deferredScripts.length > 0) {
    result = result.replace('</body>', `    ${deferredScripts.join('\n    ')}\n  </body>`);
  }

  return result;
}
