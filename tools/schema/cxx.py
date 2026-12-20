"""Small helpers to normalise the original's C++ and match it against templates. Standard library only."""
import re

STR = r'"(?:[^"\\]|\\.)*"'


def strip_comments(s):
    out, i, n = [], 0, len(s)
    while i < n:
        c = s[i]
        if c in "\"'":
            j = i + 1
            while s[j] != c:
                j += 2 if s[j] == "\\" else 1
            out.append(s[i:j + 1])
            i = j + 1
        elif s.startswith("//", i):
            j = s.find("\n", i)
            i = n if j < 0 else j
        elif s.startswith("/*", i):
            i = s.index("*/", i) + 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def close(s, i, a, b):
    """Index of the b that closes the a at s[i], skipping string literals."""
    d = 0
    while True:
        c = s[i]
        if c == '"':
            i += 1
            while s[i] != '"':
                i += 2 if s[i] == "\\" else 1
        elif c == a:
            d += 1
        elif c == b:
            d -= 1
            if d == 0:
                return i
        i += 1


def tight(s):
    """Remove every space outside string literals that isn't between two word characters."""
    parts = re.split("(" + STR + ")", s)
    for k in range(0, len(parts), 2):
        p = re.sub(r"\s+", " ", parts[k])
        p = re.sub(r"(?<!\w) | (?!\w)", "", p)
        parts[k] = p
    return "".join(parts)


def drop_call(s, name):
    """Remove every statement `name(...);`."""
    pat = re.compile(r"(?<![\w.])" + re.escape(name) + r"\(")
    while True:
        m = pat.search(s)
        if not m:
            return s
        e = close(s, m.end() - 1, "(", ")")
        if s[e + 1] != ";":
            raise SystemExit("unexpected text after " + s[m.start():e + 5])
        s = s[:m.start()] + s[e + 2:]


UNRECOGNISED = tight('''else{ unrecognizedXmlTags.append(xmlReader.name().toString()); unrecognizedXmlLineNumbers.append(xmlReader.lineNumber());
unrecognizedXmlColumnNumbers.append(xmlReader.columnNumber()); xmlReader.skipCurrentElement(); xmlReaderNumberOfUnrecognizedFields++; }''')


def norm(b):
    b = strip_comments(b)
    b = tight(b).replace("this->", "")
    parts = re.split("(" + STR + ")", b)  # logging to a string that is never kept
    b = "".join(parts)
    b = re.sub(r"xmlReadingLog\+=(?:" + STR + r'|[^;"])*;', "", b)
    b = drop_call(b, "assert")
    b = b.replace(UNRECOGNISED, "ELSE")
    b = b.replace("delete cn;cn=nullptr;return nullptr;", "FAIL;").replace("delete cn;return nullptr;", "FAIL;")
    return b


def literal(s):
    """Value of one or more adjacent C++ string literals."""
    out = ""
    for m in re.finditer(STR, s):
        t = m[0][1:-1]
        out += re.sub(r"\\(.)", lambda k: {"n": "\n", "t": "\t", '"': '"', "\\": "\\", "'": "'", "%": "%"}[k[1]], t)
    return out


_cache = {}


def template(t):
    """Compile a template: `<a>` is a name (the same name again must repeat the text), `<a$>` one or more adjacent
    string literals, `<a#>` an integer and `<a*>` a simple expression. Everything else is literal C++."""
    if t in _cache:
        return _cache[t]
    seen, out, i = set(), "", 0
    kinds = {"$": "S", "#": "N", "*": "E", "": "W"}  # placeholders are words while spaces are removed
    src = tight(re.sub(r"<(?!int>)([a-z]\w*)([$#*]?)>", lambda m: "QQ%s%sQQ" % (kinds[m[2]], m[1]), re.sub(r"\s+", " ", t)))
    for m in re.finditer(r"QQ([SNEW])(\w+?)QQ", src):
        out += re.escape(src[i:m.start()])
        i = m.end()
        n, k = m[2], m[1]
        if n in seen:
            out += "(?P=%s)" % n
        else:
            seen.add(n)
            out += "(?P<%s>%s)" % (n, {"W": r"\w+", "S": STR + "(?:" + STR + ")*", "N": r"-?\d+", "E": r"[\w>*/+\-.]+?"}[k])
    out += re.escape(src[i:])
    _cache[t] = re.compile(out)
    return _cache[t]


def match(templates, s, pos=0, full=False):
    """First template that matches at pos: (key, groups, end)."""
    for key, t in templates:
        r = template(t)
        m = r.fullmatch(s, pos) if full else r.match(s, pos)
        if m:
            return key, m.groupdict(), m.end()
    return None


def functions(src, pattern):
    """(match, normalised body) of each top-level function whose header matches."""
    for m in re.finditer(pattern, src, re.M):
        i = src.index("{", m.end() - 1)
        e = src.index("\n}\n", i)
        yield m, src[i + 1:e + 1]
