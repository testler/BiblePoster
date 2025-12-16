(function () {
    var canvas = document.getElementById('canvas');
    var ctx = canvas.getContext('2d');
    var input = document.getElementById('quoteInput');
    var sizeSelect = document.getElementById('sizePreset');
    var downloadBtn = document.getElementById('downloadBtn');

    var fonts = {
        script: '"Pinyon Script", cursive',
        serif: '"Cormorant Garamond", serif',
        serifBold: '"Cormorant Garamond", serif'
    };

    var styleConfig = {
        script:    { font: fonts.script,    sizeFactor: 0.06,  weight: '400', transform: 'none',      lineHeight: 1.25 },
        huge:      { font: fonts.serifBold, sizeFactor: 0.092, weight: '700', transform: 'uppercase', lineHeight: 1.05 },
        big:       { font: fonts.serifBold, sizeFactor: 0.076, weight: '700', transform: 'uppercase', lineHeight: 1.08 },
        smallcaps: { font: fonts.serif,     sizeFactor: 0.036, weight: '600', transform: 'uppercase', lineHeight: 1.28, letterSpacing: 0.12 },
        italic:    { font: fonts.serif,     sizeFactor: 0.04,  weight: '400', transform: 'none',      lineHeight: 1.28, italic: true },
        ref:       { font: fonts.serif,     sizeFactor: 0.032, weight: '400', transform: 'none',      lineHeight: 1.25, italic: true },
        normal:    { font: fonts.serif,     sizeFactor: 0.036, weight: '600', transform: 'uppercase', lineHeight: 1.28, letterSpacing: 0.08 }
    };

    var pendingDownload = false;
    var branchImage = new Image();
    branchImage.src = 'branch.png';
    branchImage.onload = function () {
        render();
        if (pendingDownload) {
            pendingDownload = false;
            setTimeout(function () { download(); }, 0);
        }
    };

    var inlineTagNames = ['script', 'huge', 'big', 'smallcaps', 'italic', 'ref', 'normal'];
    var inlineTagSet = inlineTagNames.reduce(function (acc, t) { acc[t] = true; return acc; }, {});

    function parseInlineSpans(lineText, defaultStyle) {
        var spans = [];
        var styleStack = [defaultStyle || 'normal'];
        var tagRegex = /\[(\/?)(script|huge|big|smallcaps|italic|ref)\]/ig;
        var lastIndex = 0;
        var match;

        while ((match = tagRegex.exec(lineText)) !== null) {
            if (match.index > lastIndex) {
                spans.push({ style: styleStack[styleStack.length - 1], text: lineText.slice(lastIndex, match.index) });
            }
            var isClose = match[1] === '/';
            var tag = match[2].toLowerCase();
            if (!isClose) styleStack.push(tag);
            else if (styleStack.length > 1) styleStack.pop();
            lastIndex = tagRegex.lastIndex;
        }

        if (lastIndex < lineText.length) spans.push({ style: styleStack[styleStack.length - 1], text: lineText.slice(lastIndex) });

        var cleaned = [];
        for (var i = 0; i < spans.length; i++) {
            if (spans[i].text.length === 0) continue;
            cleaned.push(spans[i]);
        }
        return cleaned.length ? cleaned : [{ style: defaultStyle || 'normal', text: lineText }];
    }

    function parseLines(text) {
        var lines = text.split('\n');
        var parsed = [];

        for (var i = 0; i < lines.length; i++) {
            var raw = lines[i];
            if (raw.trim() === '') {
                parsed.push({ type: 'blank' });
                continue;
            }

            if (raw.trim().toLowerCase() === '[branch]') {
                parsed.push({ type: 'branch' });
                continue;
            }

            var lineTagMatch = raw.match(/^\[(script|huge|big|smallcaps|italic|ref|normal)\]\s*/i);
            var defaultStyle = 'normal';
            var lineBody = raw;
            if (lineTagMatch) {
                defaultStyle = lineTagMatch[1].toLowerCase();
                lineBody = raw.slice(lineTagMatch[0].length);
            }

            parsed.push({ type: 'text', spans: parseInlineSpans(lineBody, defaultStyle) });
        }

        return parsed;
    }

    function getSpanFont(style, width) {
        var cfg = styleConfig[style] || styleConfig.normal;
        var fontSize = Math.round(width * cfg.sizeFactor);
        var fontStyle = cfg.italic ? 'italic ' : '';
        var font = fontStyle + cfg.weight + ' ' + fontSize + 'px ' + cfg.font;
        var letterSpacingPx = cfg.letterSpacing ? (fontSize * cfg.letterSpacing * 0.08) : 0;
        return { style: style, cfg: cfg, font: font, fontSize: fontSize, letterSpacingPx: letterSpacingPx, lineHeightPx: fontSize * cfg.lineHeight };
    }

    function applySpanTransform(cfg, text) {
        return cfg.transform === 'uppercase' ? text.toUpperCase() : text;
    }

    function tokenizeSpans(spans, width) {
        var tokens = [];
        for (var i = 0; i < spans.length; i++) {
            var style = spans[i].style;
            if (!inlineTagSet[style]) style = 'normal';
            var fontInfo = getSpanFont(style, width);
            var t = applySpanTransform(fontInfo.cfg, spans[i].text);
            var parts = t.split(/(\s+)/);
            for (var p = 0; p < parts.length; p++) {
                if (parts[p].length === 0) continue;
                tokens.push({ text: parts[p], isSpace: /^\s+$/.test(parts[p]), fontInfo: fontInfo });
            }
        }
        return tokens;
    }

    function measureToken(token) {
        ctx.font = token.fontInfo.font;
        if (!token.fontInfo.letterSpacingPx || token.text.length <= 1) return ctx.measureText(token.text).width;
        var w = 0;
        for (var i = 0; i < token.text.length; i++) {
            w += ctx.measureText(token.text[i]).width;
            if (i < token.text.length - 1) w += token.fontInfo.letterSpacingPx;
        }
        return w;
    }

    function trimLineTokens(tokens) {
        var start = 0;
        var end = tokens.length - 1;
        while (start <= end && tokens[start].isSpace) start++;
        while (end >= start && tokens[end].isSpace) end--;
        return tokens.slice(start, end + 1);
    }

    function wrapTokens(tokens, maxWidth) {
        var lines = [];
        var current = [];
        var currentWidth = 0;
        var lastBreakIndex = -1;
        var widthAtLastBreak = 0;

        for (var i = 0; i < tokens.length; i++) {
            var token = tokens[i];
            var tokenWidth = measureToken(token);
            current.push(token);
            currentWidth += tokenWidth;

            if (token.isSpace) {
                lastBreakIndex = current.length - 1;
                widthAtLastBreak = currentWidth;
            }

            if (currentWidth > maxWidth && current.length > 1) {
                if (lastBreakIndex >= 0) {
                    var lineTokens = trimLineTokens(current.slice(0, lastBreakIndex));
                    if (lineTokens.length) lines.push(lineTokens);
                    current = current.slice(lastBreakIndex + 1);
                    currentWidth = 0;
                    lastBreakIndex = -1;
                    widthAtLastBreak = 0;
                    for (var r = 0; r < current.length; r++) currentWidth += measureToken(current[r]);
                } else {
                    var forced = trimLineTokens(current.slice(0, current.length - 1));
                    if (forced.length) lines.push(forced);
                    current = [token];
                    currentWidth = tokenWidth;
                }
            }
        }

        var last = trimLineTokens(current);
        if (last.length) lines.push(last);
        return lines;
    }

    function lineMetrics(lineTokens) {
        var width = 0;
        var height = 0;
        for (var i = 0; i < lineTokens.length; i++) {
            width += measureToken(lineTokens[i]);
            if (lineTokens[i].fontInfo.lineHeightPx > height) height = lineTokens[i].fontInfo.lineHeightPx;
        }
        return { width: width, height: height };
    }

    function drawToken(token, x, y) {
        ctx.font = token.fontInfo.font;
        if (!token.fontInfo.letterSpacingPx || token.text.length <= 1) {
            ctx.fillText(token.text, x, y);
            return x + ctx.measureText(token.text).width;
        }
        var cursor = x;
        for (var i = 0; i < token.text.length; i++) {
            ctx.fillText(token.text[i], cursor, y);
            cursor += ctx.measureText(token.text[i]).width;
            if (i < token.text.length - 1) cursor += token.fontInfo.letterSpacingPx;
        }
        return cursor;
    }

    function render() {
        var sizeVal = sizeSelect.value.split('x');
        var width = parseInt(sizeVal[0], 10);
        var height = parseInt(sizeVal[1], 10);
        var dpr = window.devicePixelRatio || 1;

        canvas.width = width * dpr;
        canvas.height = height * dpr;
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#1a1a1a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        var parsed = parseLines(input.value);
        var marginX = width * 0.10;
        var maxWidth = width - marginX * 2;
        var blankHeight = height * 0.015;

        var blocks = [];
        var totalHeight = 0;

        for (var i = 0; i < parsed.length; i++) {
            var item = parsed[i];
            if (item.type === 'blank') {
                blocks.push({ type: 'blank', height: blankHeight });
                totalHeight += blankHeight;
                continue;
            }
            if (item.type === 'branch') {
                var branchWidth = Math.round(width * 0.28);
                var branchRatio = branchImage.naturalWidth > 0 ? (branchImage.naturalHeight / branchImage.naturalWidth) : 0.35;
                var branchHeight = Math.round(branchWidth * branchRatio);
                var branchPad = Math.round(width * 0.02);
                blocks.push({ type: 'branch', width: branchWidth, height: branchHeight + branchPad });
                totalHeight += branchHeight + branchPad;
                continue;
            }

            var tokens = tokenizeSpans(item.spans, width);
            var wrappedLines = wrapTokens(tokens, maxWidth);
            var lineInfos = [];
            var blockH = 0;
            for (var wli = 0; wli < wrappedLines.length; wli++) {
                var m = lineMetrics(wrappedLines[wli]);
                lineInfos.push({ tokens: wrappedLines[wli], width: m.width, height: m.height });
                blockH += m.height;
            }

            blocks.push({ type: 'text', lines: lineInfos, height: blockH });
            totalHeight += blockH;
        }

        var y = (height - totalHeight) / 2;
        var centerX = width / 2;

        for (var j = 0; j < blocks.length; j++) {
            var block = blocks[j];
            if (block.type === 'blank') {
                y += block.height;
                continue;
            }
            if (block.type === 'branch') {
                var bw = block.width;
                var bh = block.height;
                var imgH = bh - Math.round(width * 0.02);
                var imgW = bw;
                if (branchImage.naturalWidth > 0 && branchImage.naturalHeight > 0) {
                    ctx.drawImage(branchImage, centerX - imgW / 2, y, imgW, imgH);
                }
                y += bh;
                continue;
            }

            for (var k = 0; k < block.lines.length; k++) {
                var line = block.lines[k];
                var startX = centerX - line.width / 2;
                var cursorX = startX;
                for (var t = 0; t < line.tokens.length; t++) cursorX = drawToken(line.tokens[t], cursorX, y);
                y += line.height;
            }
        }
    }

    function download() {
        if (/\[branch\]/i.test(input.value) && branchImage.naturalWidth === 0) {
            pendingDownload = true;
            return;
        }
        var link = document.createElement('a');
        var firstLine = input.value.split('\n').find(function (l) { return l.trim() !== ''; }) || 'quote';
        var filename = firstLine.replace(/^\[.*?\]\s*/, '').replace(/[^a-zA-Z0-9]+/g, '_').substring(0, 30) + '.png';
        link.download = filename;
        link.href = canvas.toDataURL('image/png');
        link.click();
    }

    input.addEventListener('input', render);
    sizeSelect.addEventListener('change', render);
    downloadBtn.addEventListener('click', download);

    document.fonts.ready.then(render);
})();

