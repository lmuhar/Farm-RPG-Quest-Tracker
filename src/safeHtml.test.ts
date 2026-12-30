import { describe, it, expect } from 'vitest';
import quests from './data/quests.json';
import { sanitizeDescriptionHtml as clean, sanitizeDescriptions } from './safeHtml';

describe('sanitizeDescriptionHtml', () => {
  it('keeps simple formatting tags', () => {
    expect(clean('Hello<br><b>there</b> <i>friend</i><ul><li>One</li></ul>'))
      .toBe('Hello<br><b>there</b> <i>friend</i><ul><li>One</li></ul>');
  });

  it('lower-cases tag names and drops every attribute', () => {
    expect(clean('<B>x</B><font size="+2" color=red>big</font><div style="font-size:2rem">d</div>'))
      .toBe('<b>x</b><font>big</font><div>d</div>');
    expect(clean('<b title="x()">x</b>')).toBe('<b>x</b>');
  });

  it('writes self-closing and closing void tags as plain void tags', () => {
    expect(clean('a<br/>b<br />c</br><hr>')).toBe('a<br>b<br>c<hr>');
  });

  it('removes tags that are not on the list but keeps their text', () => {
    expect(clean('<a href="gold.php">Gold</a> <img src=x title=x()>!')).toBe('Gold !');
    expect(clean('<form><input value="v"><button>Go</button></form>')).toBe('Go');
  });

  it('drops script and style elements with their content', () => {
    expect(clean('a<script>x()</script>b<STYLE>p{}</STYLE>c')).toBe('abc');
    expect(clean('a<svg><script>x</script></svg>b')).toBe('ab');
  });

  it('drops everything after a script tag that never closes', () => {
    expect(clean('a<script>x()')).toBe('a');
  });

  it('escapes stray angle brackets, quotes and bare ampersands', () => {
    expect(clean('1 < 2 > 0 "q" Tom & Jerry')).toBe('1 &lt; 2 &gt; 0 &quot;q&quot; Tom &amp; Jerry');
    expect(clean('<!-- note -->')).toBe('&lt;!-- note --&gt;');
  });

  it('keeps existing character references', () => {
    expect(clean('&lt;b&gt; &amp; &#39; &#x27; &nbsp;')).toBe('&lt;b&gt; &amp; &#39; &#x27; &nbsp;');
  });

  it('handles nested and malformed tags', () => {
    expect(clean('<scr<script>x</script>ipt>x()</script>')).toBe('&lt;script&gt;x()');
    expect(clean('<img src="a>" title="b">')).toBe('&quot; title=&quot;b&quot;&gt;');
  });

  it('leaves no attributes or unknown tags in any quest description', () => {
    for (const q of quests) {
      if (!q.description) continue;
      const out = clean(q.description);
      for (const m of out.matchAll(/<\/?([a-z]+)[^>]*>/g)) {
        expect(m[0]).toMatch(/^<\/?[a-z]+>$/);
      }
      expect(out).not.toMatch(/<(script|a|img|iframe)\b/i);
    }
  });
});

describe('sanitizeDescriptions', () => {
  it('cleans every description in the map', () => {
    expect(sanitizeDescriptions({ a: '<i>x</i>', b: '<img src=x>y' })).toEqual({ a: '<i>x</i>', b: 'y' });
  });
});
