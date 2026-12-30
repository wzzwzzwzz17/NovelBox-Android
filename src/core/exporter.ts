// ============================================================================
// NovelBox Core Engine — 4-Stage Publishing Export Pipeline
// Stage 1: Active Spine Linearization (ignores authorInputCabin/meta_chat/branches)
// Stage 2: Scope-Limited Regex Scrubbing + Permanent Export Whitelist Protection
// Stage 3: Chinese Publishing Typography Normalization & Smart Chapter Numbering
// Stage 4: Clean TXT, Clean Markdown, and Standard EPUB 3.0 (`fflate` STORE mimetype)
// (Dimension 10)
// ============================================================================

import { strToU8, zipSync, type Zippable } from 'fflate';
import fastDiff from 'fast-diff';
import type {
  Book,
  Chapter,
  ChapterNumberStyle,
  ExportPreset,
  ParsedTurnAST,
  SceneNode,
  ScrubEvent,
} from './schema';
import { computeBigramJaccard } from './streamGuard';
import { countEffectiveNovelChars } from './wordCountEngine';

export interface ExportedChapter {
  chapterId: string;
  volumeId: string;
  volumeTitle: string;
  chapterKind: Chapter['chapterKind'];
  rawTitle: string;
  formattedHeading: string;
  /** Raw concatenated Stage 1 prose before Stage 2/3 scrubbing */
  rawProse: string;
  /** Final scrubbed & normalized paragraphs */
  paragraphs: string[];
  charCount: number;
}

export interface ExportPipelineResult {
  bookTitle: string;
  author: string;
  chapters: ExportedChapter[];
  totalEffectiveChars: number;
  scrubEvents: ScrubEvent[];
  warnings: ScrubEvent[];
  txtContent: string;
  txtBytes: Uint8Array;
  markdownContent: string;
  epubBytes?: Uint8Array;
}

/**
 * Computes a stable, deterministic FNV-1a hex fingerprint for a scrub candidate
 * so `book.exportWhitelist[fingerprint] = true` permanently exempts that exact slice.
 */
export function computeScrubFingerprint(
  chapterId: string,
  sceneNodeId: string,
  ruleId: string,
  originalSlice: string,
): string {
  const input = `${chapterId}|${sceneNodeId}|${ruleId}|${originalSlice}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `scrub_${ruleId}_${hex}`;
}

/**
 * Computes inline character diff segments between original and scrubbed slices
 * for UI Export Diff Preview.
 */
export function computeExportDiff(
  originalText: string,
  scrubbedText: string,
): Array<{ op: 'equal' | 'delete' | 'insert'; text: string }> {
  const diffs = fastDiff(originalText, scrubbedText);
  return diffs.map(([code, text]) => ({
    op: code === -1 ? 'delete' : code === 1 ? 'insert' : 'equal',
    text,
  }));
}

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const CN_UNITS = ['', '十', '百', '千'];

/**
 * Converts a positive integer (1..9999) into standard Chinese publishing numerals
 * (e.g., 1 -> "一", 10 -> "十", 12 -> "十二", 105 -> "一百零五").
 */
export function toChineseNumeral(num: number): string {
  const n = Math.floor(num);
  if (n <= 0) return '零';
  if (n >= 10000) return String(n);
  if (n < 10) return CN_DIGITS[n];
  if (n < 20) return n === 10 ? '十' : `十${CN_DIGITS[n % 10]}`;

  const digits = String(n).split('').map(Number);
  const len = digits.length;
  let result = '';
  let zeroPending = false;

  for (let i = 0; i < len; i++) {
    const d = digits[i];
    const unitPos = len - 1 - i;
    if (d === 0) {
      zeroPending = true;
    } else {
      if (zeroPending && result.length > 0) {
        result += '零';
      }
      zeroPending = false;
      result += CN_DIGITS[d] + CN_UNITS[unitPos];
    }
  }
  return result;
}

const ALREADY_NUMBERED_TITLE_RE =
  /^(?:第[零一二三四五六七八九十百千万两\d]+[章节回卷集部]|序章|序幕|楔子|引子|尾声|终章|后记|番外|Chapter\s+\d+|Prologue|Epilogue)/i;

/**
 * Formats a chapter heading while intelligently skipping auto-numbering for
 * prologues, epilogues, extras, and titles that already carry a chapter prefix.
 */
export function formatChapterHeading(
  chapter: Pick<Chapter, 'title' | 'chapterKind'>,
  mainChapterOrdinal: number,
  style: ChapterNumberStyle,
): string {
  const cleanTitle = chapter.title.trim() || `无题`;
  if (style === 'raw') return cleanTitle;
  if (chapter.chapterKind !== 'main') return cleanTitle;
  if (ALREADY_NUMBERED_TITLE_RE.test(cleanTitle)) return cleanTitle;

  switch (style) {
    case 'cn_num':
      return `第${toChineseNumeral(mainChapterOrdinal)}章 ${cleanTitle}`;
    case 'arabic':
      return `第${mainChapterOrdinal}章 ${cleanTitle}`;
    case 'english':
      return `Chapter ${mainChapterOrdinal}: ${cleanTitle}`;
    default:
      return cleanTitle;
  }
}

// ---------------------------------------------------------------------------
// Stage 2: Scope-Limited Scrubbers
// ---------------------------------------------------------------------------

const PROTOCOL_XML_LEAK_RE =
  /<(?:think|beat_plan|scene_anchor_card|execution_directives|plot_guidance|output_contract)(?:\s+[^>]*)?>[\s\S]*?<\/(?:think|beat_plan|scene_anchor_card|execution_directives|plot_guidance|output_contract)>|<\/?(?:output|prose|novel|story|content|response|scene_break)(?:\s+[^>]*)?\/?>/gi;

const HEAD_PREAMBLE_LINE_RE =
  /^(?:(?:好的|没问题|当然|明白|收到|了解)[，,！!。.\s]*(?:为您|为你|下面为您|以下为您|接下来为您|我将为您|这就为您|下面|以下)?[^\n]{0,36}?(?:续写|创作|编写|撰写|重写|改写|正文|内容|如下)[：:]\s*|(?:以下是|下面为您呈现|为您续写如下|正文如下|续写如下|重写如下|改写如下)[^\n]{0,30}[：:]\s*|(?:Sure|Certainly|Of course|Here(?:'s| is))[^\n]{0,50}:\s*)$/i;

const HEAD_INLINE_PREAMBLE_RE =
  /^(?:(?:好的|没问题|当然|明白)[，,！!。.\s]*(?:为您|为你|下面为您|以下为您)?[^\n]{0,30}?(?:续写如下|创作如下|正文如下|重写如下)[：:]\s*|(?:为您续写如下|正文如下|续写如下|重写如下)[：:]\s*)/;

const TAIL_POSTSCRIPT_LINE_RE =
  /^(?:[（(\[【]?\s*(?:本段|本章|本次|本轮|以上|当前|全文)?\s*(?:字数)?\s*(?:共|共计|总计|合计)?\s*(?:约|大约)?\s*(?:字数)?\s*[:：]?\s*(?:约|大约)?\d{2,5}\s*(?:字|汉字|个字|有效字|words?)\s*(?:左右)?\s*[）)\]】]?[。.\s]*|(?:如果您|如果你|如需|需要我|是否需要|要不要|希望(?:这段|以上|本次))[^\n]{0,140}[？?。!！\s]*|---+)$/i;

const AGGRESSIVE_META_NOTE_LINE_RE =
  /^(?:注|备注|PS|P\.S\.|作者注|写作说明|提示)[：:]\s*.+$/i;

function collectAstSignatures(ast: ParsedTurnAST): string[] {
  const sigs: string[] = [];
  for (const h of ast.hardDirectives) {
    // Strip outer delimiters from rawText to get inner body
    if (h.rawText.length >= 2) {
      sigs.push(h.rawText.slice(1, -1).trim());
    }
  }
  for (const s of ast.softDirectives) {
    if (s.instruction.trim()) {
      sigs.push(s.instruction.trim());
    }
  }
  return sigs.filter((s) => s.length >= 2);
}

function normalizeSig(s: string): string {
  return s.replace(/[\s\u3000：:，,。！!？?]/g, '').toLowerCase();
}

function matchesSceneAstSignature(inner: string, signatures: string[]): boolean {
  const trimmed = inner.trim();
  if (!trimmed || signatures.length === 0) return false;
  if (/^D\d+\s*[:：]/.test(trimmed)) return true;

  const normInner = normalizeSig(trimmed);
  for (const sig of signatures) {
    const normSig = normalizeSig(sig);
    if (!normSig) continue;
    if (normInner === normSig) return true;
    if (normInner.length >= 6 && normSig.length >= 6) {
      if (computeBigramJaccard(trimmed, sig) >= 0.75) {
        return true;
      }
    }
  }
  return false;
}

interface SceneScrubContext {
  chapterId: string;
  scene: SceneNode;
  openDelim: string;
  closeDelim: string;
  whitelist: Record<string, true>;
  scrubLevel: ExportPreset['scrubLevel'];
  events: ScrubEvent[];
}

function scrubSceneProse(prose: string, ctx: SceneScrubContext): string {
  let text = prose;
  const { chapterId, scene, openDelim, closeDelim, whitelist, scrubLevel, events } = ctx;

  const applyOrWhitelist = (
    ruleId: string,
    reason: string,
    severity: ScrubEvent['severity'],
    originalSlice: string,
    replacementSlice: string,
  ): string => {
    const fingerprint = computeScrubFingerprint(chapterId, scene.id, ruleId, originalSlice);
    const whitelisted = Boolean(whitelist[fingerprint]);
    events.push({
      fingerprint,
      chapterId,
      sceneNodeId: scene.id,
      stage: 2,
      ruleId,
      reason,
      severity,
      originalSlice,
      replacementSlice,
      whitelisted,
    });
    return whitelisted ? originalSlice : replacementSlice;
  };

  // 2A. Protocol XML leak scrub (all scrub levels)
  text = text.replace(PROTOCOL_XML_LEAK_RE, (match) =>
    applyOrWhitelist(
      'protocol_xml_leak',
      '检测到泄漏的内部协议 XML 标签',
      'auto_safe',
      match,
      '',
    ),
  );

  // 2B. AST-signature-bound directive leak scrub (STRICTLY protects in-story 【叮！】 / 【紧急密令】)
  const astSignatures = collectAstSignatures(scene.authorInputCabin.ast);
  if (astSignatures.length > 0 && openDelim && closeDelim) {
    let out = '';
    let idx = 0;
    while (idx < text.length) {
      const openIdx = text.indexOf(openDelim, idx);
      if (openIdx < 0) {
        out += text.slice(idx);
        break;
      }
      const closeIdx = text.indexOf(closeDelim, openIdx + openDelim.length);
      if (closeIdx < 0) {
        out += text.slice(idx);
        break;
      }
      out += text.slice(idx, openIdx);
      const fullSlice = text.slice(openIdx, closeIdx + closeDelim.length);
      const inner = text.slice(openIdx + openDelim.length, closeIdx);
      if (matchesSceneAstSignature(inner, astSignatures)) {
        out += applyOrWhitelist(
          'ast_directive_leak',
          '检测到复读自本轮指令舱的泄漏指令',
          'auto_safe',
          fullSlice,
          '',
        );
      } else {
        out += fullSlice;
      }
      idx = closeIdx + closeDelim.length;
    }
    text = out;
  }

  // 2C. Scope-limited line scrubs (`standard` and `aggressive`)
  if (scrubLevel !== 'conservative') {
    const lines = text.split(/\r?\n/);

    // Scope: `head_2_lines` (inspect ONLY the first 2 non-empty lines)
    let inspectedHead = 0;
    for (let i = 0; i < lines.length && inspectedHead < 2; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      inspectedHead += 1;

      if (HEAD_PREAMBLE_LINE_RE.test(trimmed)) {
        lines[i] = applyOrWhitelist(
          'head_2_lines_preamble',
          '首部前 2 行检测到模型寒暄开场白',
          'auto_safe',
          lines[i],
          '',
        );
      } else {
        const inlineMatch = lines[i].match(HEAD_INLINE_PREAMBLE_RE);
        if (inlineMatch && inlineMatch[0].length > 0 && inlineMatch[0].length < lines[i].length) {
          const prefix = inlineMatch[0];
          const replaced = applyOrWhitelist(
            'head_2_lines_inline_preamble',
            '首部行内检测到模型寒暄前缀',
            'review_recommended',
            prefix,
            '',
          );
          lines[i] = replaced + lines[i].slice(prefix.length);
        }
      }
    }

    // Scope: `tail_3_lines` (inspect ONLY the last 3 non-empty lines)
    let inspectedTail = 0;
    for (let i = lines.length - 1; i >= 0 && inspectedTail < 3; i--) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      inspectedTail += 1;

      if (TAIL_POSTSCRIPT_LINE_RE.test(trimmed)) {
        lines[i] = applyOrWhitelist(
          'tail_3_lines_postscript',
          '尾部后 3 行检测到字数汇报或助手结语',
          'auto_safe',
          lines[i],
          '',
        );
      } else if (scrubLevel === 'aggressive' && AGGRESSIVE_META_NOTE_LINE_RE.test(trimmed)) {
        lines[i] = applyOrWhitelist(
          'tail_3_lines_meta_note',
          '尾部检测到疑似助手附注（激进净化）',
          'review_recommended',
          lines[i],
          '',
        );
      }
    }

    text = lines.join('\n');
  }

  return text.trim();
}

// ---------------------------------------------------------------------------
// Stage 3: Chinese Publishing Typography Normalization
// ---------------------------------------------------------------------------

function normalizeStraightDoubleQuotes(text: string, openQ: string, closeQ: string): string {
  let isOpen = true;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      out += isOpen ? openQ : closeQ;
      isOpen = !isOpen;
    } else {
      out += ch;
    }
  }
  return out;
}

function stripMarkdownSyntax(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');
}

function normalizeParagraphTypography(rawParagraph: string, preset: ExportPreset): string {
  let p = rawParagraph.replace(/^[\s\u3000]+/, '').trimEnd();
  if (!p) return '';

  // Strip Markdown formatting for clean TXT publishing
  if (preset.stripMarkdownInTxt && preset.format === 'txt') {
    p = stripMarkdownSyntax(p);
  }

  // Ellipsis normalization -> standard Chinese six-dot ellipsis `……`
  p = p
    .replace(/\.{3,}/g, '……')
    .replace(/。{3,}/g, '……')
    .replace(/…{3,}/g, '……')
    .replace(/……\./g, '……');

  // Em-dash normalization -> standard Chinese double em-dash `——`
  p = p.replace(/(?<![-\w])-{2,3}(?![-\w])/g, '——');

  // Quote normalization
  if (preset.normalizeQuotes === 'cn_curly') {
    p = p
      .replace(/「/g, '“')
      .replace(/」/g, '”')
      .replace(/『/g, '‘')
      .replace(/』/g, '’');
    p = normalizeStraightDoubleQuotes(p, '“', '”');
  } else if (preset.normalizeQuotes === 'corner') {
    p = p
      .replace(/“/g, '「')
      .replace(/”/g, '」')
      .replace(/‘/g, '『')
      .replace(/’/g, '』');
    p = normalizeStraightDoubleQuotes(p, '「', '」');
  }

  if (preset.indentParagraphs && !p.startsWith('\u3000\u3000')) {
    p = `\u3000\u3000${p}`;
  }

  return p;
}

// ---------------------------------------------------------------------------
// Stage 4: Standard EPUB 3.0 Archive Builder (`fflate`)
// ---------------------------------------------------------------------------

function escapeXmlAttrAndText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildChapterXhtml(title: string, paragraphs: string[]): string {
  const escTitle = escapeXmlAttrAndText(title);
  const bodyParas = paragraphs
    .map((p) => `    <p>${escapeXmlAttrAndText(p.replace(/^\u3000+/, ''))}</p>`)
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    `    <title>${escTitle}</title>`,
    '    <link rel="stylesheet" type="text/css" href="style.css" />',
    '  </head>',
    '  <body>',
    '    <section epub:type="chapter">',
    `      <h1>${escTitle}</h1>`,
    bodyParas,
    '    </section>',
    '  </body>',
    '</html>',
  ].join('\n');
}

/**
 * Generates a standards-compliant EPUB 3.0 `Uint8Array` ZIP archive using `fflate`:
 * - `mimetype` is the FIRST entry, stored uncompressed (`level: 0`, STORE method 0)
 * - Includes `META-INF/container.xml`, `OEBPS/content.opf`, `OEBPS/nav.xhtml`,
 *   `OEBPS/style.css`, and individual chapter XHTML files.
 */
export function buildEpubUint8Array(
  book: Pick<Book, 'id' | 'title' | 'author' | 'synopsis' | 'updatedAt'>,
  chapters: ExportedChapter[],
): Uint8Array {
  const bookId = escapeXmlAttrAndText(`urn:uuid:novelbox-${book.id}`);
  const bookTitle = escapeXmlAttrAndText(book.title || '未命名作品');
  const bookAuthor = escapeXmlAttrAndText(book.author || '佚名');
  const modifiedIso = new Date(book.updatedAt || Date.now())
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');

  const containerXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
    '  <rootfiles>',
    '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />',
    '  </rootfiles>',
    '</container>',
  ].join('\n');

  const styleCss = [
    'body { font-family: "LXGW WenKai", "Noto Serif CJK SC", serif; line-height: 1.85; margin: 1.2em; color: #1f1f1f; }',
    'h1 { font-size: 1.35em; margin: 1.2em 0 1em; font-weight: 700; text-align: center; }',
    'p { text-indent: 2em; margin: 0 0 0.7em 0; }',
    'nav ol { list-style-type: none; padding-left: 0; }',
    'nav li { margin: 0.45em 0; }',
  ].join('\n');

  const chapterFiles: Array<{ id: string; href: string; heading: string; xhtml: string }> =
    chapters.map((ch, idx) => {
      const num = String(idx + 1).padStart(3, '0');
      const id = `ch${num}`;
      const href = `${id}.xhtml`;
      return {
        id,
        href,
        heading: ch.formattedHeading,
        xhtml: buildChapterXhtml(ch.formattedHeading, ch.paragraphs),
      };
    });

  const navItems = chapterFiles
    .map(
      (c) => `        <li><a href="${c.href}">${escapeXmlAttrAndText(c.heading)}</a></li>`,
    )
    .join('\n');

  const navXhtml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    `    <title>${bookTitle} — 目录</title>`,
    '    <link rel="stylesheet" type="text/css" href="style.css" />',
    '  </head>',
    '  <body>',
    '    <nav epub:type="toc" id="toc">',
    '      <h1>目录</h1>',
    '      <ol>',
    navItems,
    '      </ol>',
    '    </nav>',
    '  </body>',
    '</html>',
  ].join('\n');

  const manifestItems = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />',
    '    <item id="css" href="style.css" media-type="text/css" />',
    ...chapterFiles.map(
      (c) => `    <item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml" />`,
    ),
  ].join('\n');

  const spineItems = chapterFiles
    .map((c) => `    <itemref idref="${c.id}" />`)
    .join('\n');

  const contentOpf = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">',
    '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `    <dc:identifier id="bookid">${bookId}</dc:identifier>`,
    `    <dc:title>${bookTitle}</dc:title>`,
    `    <dc:creator>${bookAuthor}</dc:creator>`,
    '    <dc:language>zh-CN</dc:language>',
    ...(book.synopsis?.trim()
      ? [`    <dc:description>${escapeXmlAttrAndText(book.synopsis.trim())}</dc:description>`]
      : []),
    `    <meta property="dcterms:modified">${modifiedIso}</meta>`,
    '  </metadata>',
    '  <manifest>',
    manifestItems,
    '  </manifest>',
    '  <spine>',
    spineItems,
    '  </spine>',
    '</package>',
  ].join('\n');

  // IMPORTANT: JS object insertion order guarantees `mimetype` is the very first ZIP entry!
  const archive: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': [strToU8(containerXml), { level: 6 }],
    'OEBPS/content.opf': [strToU8(contentOpf), { level: 6 }],
    'OEBPS/nav.xhtml': [strToU8(navXhtml), { level: 6 }],
    'OEBPS/style.css': [strToU8(styleCss), { level: 6 }],
  };

  for (const ch of chapterFiles) {
    archive[`OEBPS/${ch.href}`] = [strToU8(ch.xhtml), { level: 6 }];
  }

  return zipSync(archive);
}

/**
 * Executes the complete 4-stage NovelBox export pipeline on a `Book` using `ExportPreset`.
 */
export function runExportPipeline(
  book: Book,
  preset: ExportPreset = book.exportConfig,
): ExportPipelineResult {
  const scrubEvents: ScrubEvent[] = [];
  const warnings: ScrubEvent[] = [];
  const exportedChapters: ExportedChapter[] = [];

  const openDelim = book.directiveOpenDelim || '【';
  const closeDelim = book.directiveCloseDelim || '】';
  const sortedVolumes = [...book.volumes].sort((a, b) => a.volumeIndex - b.volumeIndex);

  let mainChapterOrdinal = 0;

  for (const vol of sortedVolumes) {
    if (!vol.includeInExport) continue;

    for (const chId of vol.chapterIds) {
      const chapter = book.chapters[chId];
      if (!chapter || !chapter.includeInExport) continue;

      if (chapter.chapterKind === 'main') {
        mainChapterOrdinal += 1;
      }
      const formattedHeading = formatChapterHeading(
        chapter,
        mainChapterOrdinal,
        preset.chapterNumberStyle,
      );

      // Stage 1: Linearize active spine only (physically ignore meta_chat, authorInputCabin, inactive branches)
      const sortedScenes = [...chapter.scenes].sort((a, b) => a.orderIndex - b.orderIndex);
      const rawSceneTexts: string[] = [];
      const scrubbedSceneTexts: string[] = [];

      for (const scene of sortedScenes) {
        if (scene.nodeKind === 'meta_chat' || !scene.includeInManuscript) {
          continue;
        }
        if (!scene.activeVersionId) {
          continue;
        }

        const activeVer = scene.generations.find((g) => g.id === scene.activeVersionId);
        if (!activeVer) continue;

        if (activeVer.status === 'refusal_detected' || activeVer.status === 'aborted') {
          const ruleId =
            activeVer.status === 'refusal_detected' ? 'refusal_node_warning' : 'aborted_node_warning';
          const originalSlice = activeVer.finalProse.slice(0, 80);
          const fingerprint = computeScrubFingerprint(chapter.id, scene.id, ruleId, originalSlice);
          const whitelisted = Boolean(book.exportWhitelist[fingerprint]);

          const warnEvt: ScrubEvent = {
            fingerprint,
            chapterId: chapter.id,
            sceneNodeId: scene.id,
            stage: 1,
            ruleId,
            reason:
              activeVer.status === 'refusal_detected'
                ? '该节点当前选中版本状态为拒答（refusal_detected），已阻止导出污染正文。'
                : '该节点当前选中版本状态为异常中断（aborted），建议复核完整性。',
            severity: 'warning_refusal',
            originalSlice,
            replacementSlice: activeVer.status === 'refusal_detected' ? '' : originalSlice,
            whitelisted,
          };
          scrubEvents.push(warnEvt);
          warnings.push(warnEvt);

          if (activeVer.status === 'refusal_detected' && !whitelisted) {
            continue;
          }
        }

        const rawProse = activeVer.finalProse;
        if (!rawProse.trim()) continue;

        rawSceneTexts.push(rawProse);

        // Stage 2: Scope-limited scrubbing with whitelist exemption
        const scrubbed = scrubSceneProse(rawProse, {
          chapterId: chapter.id,
          scene,
          openDelim,
          closeDelim,
          whitelist: book.exportWhitelist,
          scrubLevel: preset.scrubLevel,
          events: scrubEvents,
        });

        if (scrubbed.trim()) {
          scrubbedSceneTexts.push(scrubbed);
        }
      }

      // Stage 3: Split into paragraphs & normalize Chinese publishing typography
      const combinedScrubbed = scrubbedSceneTexts.join('\n\n');
      const rawParagraphs = combinedScrubbed
        .split(/\r?\n+/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);

      const normalizedParagraphs = rawParagraphs
        .map((p) => normalizeParagraphTypography(p, preset))
        .filter((p) => p.length > 0);

      const chapterText = normalizedParagraphs.join('\n');
      const charCount = countEffectiveNovelChars(chapterText);

      exportedChapters.push({
        chapterId: chapter.id,
        volumeId: vol.id,
        volumeTitle: vol.title,
        chapterKind: chapter.chapterKind,
        rawTitle: chapter.title,
        formattedHeading,
        rawProse: rawSceneTexts.join('\n\n'),
        paragraphs: normalizedParagraphs,
        charCount,
      });
    }
  }

  // Stage 4: Render TXT, Clean Markdown, and EPUB 3.0 bytes
  const paraSep = preset.blankLineBetweenParagraphs ? '\n\n' : '\n';

  const txtParts: string[] = [];
  if (book.title.trim()) {
    txtParts.push(`《${book.title.trim()}》`);
    if (book.author.trim()) {
      txtParts.push(`作者：${book.author.trim()}`);
    }
    txtParts.push('');
  }

  const mdParts: string[] = [];
  if (book.title.trim()) {
    mdParts.push(`# ${book.title.trim()}`);
    if (book.author.trim()) {
      mdParts.push(`> 作者：${book.author.trim()}`);
    }
    mdParts.push('');
  }

  for (const ch of exportedChapters) {
    txtParts.push(ch.formattedHeading);
    txtParts.push('');
    txtParts.push(ch.paragraphs.join(paraSep));
    txtParts.push('');
    txtParts.push('');

    mdParts.push(`## ${ch.formattedHeading}`);
    mdParts.push('');
    mdParts.push(ch.paragraphs.map((p) => p.replace(/^\u3000+/, '')).join('\n\n'));
    mdParts.push('');
  }

  const txtContent = txtParts.join('\n').trimEnd() + '\n';
  const markdownContent = mdParts.join('\n').trimEnd() + '\n';

  const utf8Txt = strToU8(txtContent);
  let txtBytes: Uint8Array;
  if (preset.encoding === 'utf-8-bom') {
    const withBom = new Uint8Array(3 + utf8Txt.length);
    withBom[0] = 0xef;
    withBom[1] = 0xbb;
    withBom[2] = 0xbf;
    withBom.set(utf8Txt, 3);
    txtBytes = withBom;
  } else {
    txtBytes = utf8Txt;
  }

  const totalEffectiveChars = exportedChapters.reduce((sum, ch) => sum + ch.charCount, 0);
  const epubBytes =
    preset.format === 'epub' ? buildEpubUint8Array(book, exportedChapters) : undefined;

  return {
    bookTitle: book.title,
    author: book.author,
    chapters: exportedChapters,
    totalEffectiveChars,
    scrubEvents,
    warnings,
    txtContent,
    txtBytes,
    markdownContent,
    epubBytes,
  };
}
