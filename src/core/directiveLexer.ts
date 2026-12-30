// ============================================================================
// NovelBox Core Engine — Deterministic 【...】 Directive Lexer & Intent Router
// (Dimension 7)
// ============================================================================

import type {
  DirectiveScope,
  ExecutionIntent,
  HardCommandName,
  HardDirectiveNode,
  ParseDiagnostic,
  ParsedTurnAST,
  SoftDirectiveNode,
  SourceSpan,
} from './schema';

const CONFIG_COMMAND_MAP: Record<string, HardCommandName> = {
  字数: 'word_count',
  words: 'word_count',
  len: 'word_count',
  length: 'word_count',

  出场: 'cast_pin',
  cast: 'cast_pin',
  角色: 'cast_pin',
  pin: 'cast_pin',

  退场: 'cast_unpin',
  离场: 'cast_unpin',
  unpin: 'cast_unpin',
  排除: 'cast_unpin',

  视角: 'pov_lock',
  pov: 'pov_lock',

  模型: 'model',
  model: 'model',

  温度: 'temperature',
  temp: 'temperature',
  temperature: 'temperature',

  top_p: 'top_p',
  topp: 'top_p',

  禁词: 'ban_words',
  禁用词: 'ban_words',
  屏蔽词: 'ban_words',
  ban: 'ban_words',
};

const ACTION_COMMAND_MAP: Record<string, HardCommandName> = {
  续写: 'action_continue',
  继续写: 'action_continue',
  continue: 'action_continue',

  重写上段: 'action_rewrite',
  重写: 'action_rewrite',
  改写: 'action_rewrite',
  rewrite: 'action_rewrite',

  扩写: 'action_expand',
  展开写: 'action_expand',
  expand: 'action_expand',

  精简: 'action_condense',
  缩写: 'action_condense',
  压缩: 'action_condense',
  condense: 'action_condense',
};

// Keys sorted longest-first so "重写上段" matches before "重写"
const ACTION_KEYS_SORTED = Object.keys(ACTION_COMMAND_MAP).sort((a, b) => b.length - a.length);
const CONFIG_KEYS_SORTED = Object.keys(CONFIG_COMMAND_MAP).sort((a, b) => b.length - a.length);

function parseWordCountArg(rawArg: string): number | null {
  const cleaned = rawArg.trim().replace(/^[~≈约大概左右]+/, '').replace(/[字个词左右]+$/g, '').trim();
  if (!cleaned) return null;

  // Range format: e.g. 1500-2000 or 1500~2000
  const rangeMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*[-~—至到]\s*(\d+(?:\.\d+)?)$/);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 50 && b <= 100000 && b >= a) {
      return Math.round((a + b) / 2);
    }
    return null;
  }

  // K / 千 shorthand: e.g. 1.5k or 2千
  const kMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:k|K|千)$/);
  if (kMatch) {
    const val = Math.round(Number(kMatch[1]) * 1000);
    return val >= 50 && val <= 100000 ? val : null;
  }

  if (/^\d+$/.test(cleaned)) {
    const val = Number(cleaned);
    return val >= 50 && val <= 100000 ? val : null;
  }

  return null;
}

function parseListArg(rawArg: string, allowSpaceSplit: boolean): string[] {
  const trimmed = rawArg.trim();
  if (!trimmed) return [];
  const sepRe = allowSpaceSplit ? /[,，、/|;；\s]+/ : /[,，、/|;；]+/;
  return trimmed
    .split(sepRe)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

interface HardParseResult {
  matched: boolean;
  node?: HardDirectiveNode;
  diagnostic?: ParseDiagnostic;
}

function tryParseHardDirective(
  innerContent: string,
  rawText: string,
  span: SourceSpan,
): HardParseResult {
  let body = innerContent.trim();
  let scope: DirectiveScope = 'turn';

  // Persistent scene scope prefix `!` or full-width `！`
  if (body.startsWith('!') || body.startsWith('！')) {
    scope = 'scene';
    body = body.slice(1).trim();
  }

  if (!body) {
    return { matched: false };
  }

  const lowerBody = body.toLowerCase();

  // 1. Check Action Commands (may have empty argument or separator + argument)
  for (const key of ACTION_KEYS_SORTED) {
    if (lowerBody.startsWith(key)) {
      const rest = body.slice(key.length);
      if (rest.length === 0 || /^[:：=\s,，]/.test(rest)) {
        const command = ACTION_COMMAND_MAP[key];
        const arg = rest.replace(/^[:：=\s,，]+/, '').trim();
        let normalizedValue: unknown = arg || true;

        // If action_continue / action_expand / action_condense has a pure numeric target, normalize cleanly
        if (arg && (command === 'action_continue' || command === 'action_expand' || command === 'action_condense')) {
          const maybeWords = parseWordCountArg(arg);
          if (maybeWords !== null) {
            normalizedValue = { targetWords: maybeWords, note: arg };
          }
        }

        return {
          matched: true,
          node: {
            tier: 'hard',
            command,
            scope,
            rawText,
            normalizedValue,
            span,
          },
        };
      }
    }
  }

  // 2. Check Config Commands (MUST have explicit separator `:`, `：`, `=`, or whitespace)
  for (const key of CONFIG_KEYS_SORTED) {
    if (lowerBody.startsWith(key)) {
      const rest = body.slice(key.length);
      if (rest.length === 0 || /^[:：=\s]/.test(rest)) {
        const command = CONFIG_COMMAND_MAP[key];
        const arg = rest.replace(/^[:：=\s]+/, '').trim();

        switch (command) {
          case 'word_count': {
            const parsed = parseWordCountArg(arg);
            if (parsed === null) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `字数指令参数无效：“${arg || '(空)'}”，请输入 50~100000 之间的数字（如 1500、3k 或 2000-4000）。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: parsed, span },
            };
          }

          case 'cast_pin':
          case 'cast_unpin': {
            const items = parseListArg(arg, true);
            if (items.length === 0) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `${key}指令缺少角色名称参数。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: items, span },
            };
          }

          case 'pov_lock':
          case 'model': {
            if (!arg) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `${key}指令缺少参数值。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: arg, span },
            };
          }

          case 'temperature': {
            const val = Number(arg);
            if (!arg || !Number.isFinite(val) || val < 0 || val > 2.5) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `温度参数无效：“${arg || '(空)'}”，需在 0.0 ~ 2.5 范围内。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: val, span },
            };
          }

          case 'top_p': {
            const val = Number(arg);
            if (!arg || !Number.isFinite(val) || val <= 0 || val > 1) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `top_p 参数无效：“${arg || '(空)'}”，需在 (0, 1] 范围内。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: val, span },
            };
          }

          case 'ban_words': {
            const words = parseListArg(arg, false);
            if (words.length === 0) {
              return {
                matched: true,
                diagnostic: {
                  severity: 'error',
                  code: 'INVALID_HARD_ARG',
                  message: `禁词指令缺少词语列表，请使用逗号或顿号分隔。`,
                  span,
                },
              };
            }
            return {
              matched: true,
              node: { tier: 'hard', command, scope, rawText, normalizedValue: words, span },
            };
          }

          default:
            break;
        }
      }
    }
  }

  return { matched: false };
}

// Natural-language revision heuristics: strictly require meta-authorial reference
// to prior output so in-story sentences like "他决定重写账本" are NEVER misrouted.
const NL_REWRITE_LEADING_RE =
  /^(?:请)?(?:帮我)?(?:把)?(?:刚才|上一段|上面那段|上段|上一轮|这段正文|刚才那段|前一段)(?:的)?(?:内容|正文|文字|对话|描写)?(?:重写|改写|修改|改一下|改得|改成|调整|删掉|去掉|润色|重来|换一种写法)/;
const NL_REWRITE_REF_AND_VERB_RE =
  /(?:刚才那段|上一段|上面那段|上一轮|这段正文|刚才的对话|刚才的描写)[^。！？\n]{0,30}(?:重写|改写|改一下|改得|改成|删掉|去掉|调整|润色|太长|太短|太油腻|太水|不够|不对|OOC|ooc)/;
const NL_REWRITE_DIRECT_CMD_RE =
  /^(?:请)?(?:帮我)?(?:重写|改写|润色|修改)(?:一下)?(?:上一段|刚才那段|刚才这段|上面那段|上段)/;

const NL_CONTINUE_ONLY_RE =
  /^(?:请)?(?:继续写|接着写|往下写|继续往下写|接着往下写|继续生成|继续)[。！!~～\s]*$/;

function inferExecutionIntent(
  plotGuidance: string,
  hardDirectives: HardDirectiveNode[],
  softDirectives: SoftDirectiveNode[],
): ExecutionIntent {
  // 1. Explicit action commands take highest priority (last action wins if multiple)
  for (let i = hardDirectives.length - 1; i >= 0; i--) {
    const cmd = hardDirectives[i].command;
    if (cmd === 'action_rewrite') return 'REWRITE_LAST_TURN';
    if (cmd === 'action_continue') return 'CONTINUE_PROSE';
    if (cmd === 'action_expand') return 'EXPAND_LAST_TURN';
    if (cmd === 'action_condense') return 'CONDENSE_LAST_TURN';
  }

  // 2. Non-empty plot guidance
  if (plotGuidance.length > 0) {
    if (plotGuidance.length <= 120) {
      if (
        NL_REWRITE_LEADING_RE.test(plotGuidance) ||
        NL_REWRITE_REF_AND_VERB_RE.test(plotGuidance) ||
        NL_REWRITE_DIRECT_CMD_RE.test(plotGuidance)
      ) {
        return 'REWRITE_LAST_TURN';
      }
      if (NL_CONTINUE_ONLY_RE.test(plotGuidance)) {
        return 'CONTINUE_PROSE';
      }
    }
    return 'ADVANCE_PLOT';
  }

  // 3. Pure directives (no plot guidance, no action command)
  if (softDirectives.length > 0) {
    return 'AMBIGUOUS_PURE_DIRECTIVE';
  }

  return 'CONFIG_ONLY';
}

/**
 * Deterministic scanner & parser for NovelBox's inline `【...】` (or custom delimiter)
 * directive syntax. Supports:
 * - Nested bracket depth counting
 * - Backslash escape literals (`\【`, `\】`, `\\`)
 * - Custom multi-char delimiters (e.g. `{{` / `}}` for system-lit genres)
 * - Scene-scoped `!` persistent prefix
 * - Hard directives, soft directives (`D1..Dn`), diagnostics, and intent routing
 */
export function parseDirectiveInput(
  rawInput: string,
  openDelim = '【',
  closeDelim = '】',
): ParsedTurnAST {
  const open = openDelim || '【';
  const close = closeDelim || '】';
  const openLen = open.length;
  const closeLen = close.length;

  const hardDirectives: HardDirectiveNode[] = [];
  const softDirectives: SoftDirectiveNode[] = [];
  const diagnostics: ParseDiagnostic[] = [];

  let plotBuf = '';
  let i = 0;
  const len = rawInput.length;

  let depth = 0;
  let directiveStart = -1;
  let directiveInner = '';
  let softCounter = 0;

  // Track pending anchor positions relative to plotBuf before trimming
  const softAnchorRawOffsets: number[] = [];

  while (i < len) {
    // Handle backslash escaping of delimiters or backslash itself
    if (rawInput[i] === '\\') {
      if (rawInput.startsWith(open, i + 1)) {
        if (depth === 0) {
          plotBuf += open;
        } else {
          directiveInner += open;
        }
        i += 1 + openLen;
        continue;
      }
      if (rawInput.startsWith(close, i + 1)) {
        if (depth === 0) {
          plotBuf += close;
        } else {
          directiveInner += close;
        }
        i += 1 + closeLen;
        continue;
      }
      if (i + 1 < len && rawInput[i + 1] === '\\') {
        if (depth === 0) {
          plotBuf += '\\';
        } else {
          directiveInner += '\\';
        }
        i += 2;
        continue;
      }
    }

    // Check open delimiter
    if (rawInput.startsWith(open, i)) {
      if (depth === 0) {
        depth = 1;
        directiveStart = i;
        directiveInner = '';
      } else {
        depth += 1;
        directiveInner += open;
      }
      i += openLen;
      continue;
    }

    // Check close delimiter
    if (rawInput.startsWith(close, i)) {
      if (depth === 0) {
        diagnostics.push({
          severity: 'warning',
          code: 'UNMATCHED_CLOSE_BRACKET',
          message: `检测到孤立的闭合指令符 “${close}”。如为正文符号，可使用 \\${close} 转义。`,
          span: { start: i, end: i + closeLen },
        });
        plotBuf += close;
        i += closeLen;
        continue;
      }

      depth -= 1;
      if (depth === 0) {
        const span: SourceSpan = { start: directiveStart, end: i + closeLen };
        const rawText = rawInput.slice(span.start, span.end);
        const trimmedInner = directiveInner.trim();

        if (!trimmedInner) {
          diagnostics.push({
            severity: 'warning',
            code: 'EMPTY_DIRECTIVE',
            message: `空指令 ${open}${close} 已被忽略。`,
            span,
          });
        } else {
          const hardRes = tryParseHardDirective(trimmedInner, rawText, span);
          if (hardRes.matched) {
            if (hardRes.diagnostic) {
              diagnostics.push(hardRes.diagnostic);
            } else if (hardRes.node) {
              hardDirectives.push(hardRes.node);
            }
          } else {
            softCounter += 1;
            softAnchorRawOffsets.push(plotBuf.length);
            softDirectives.push({
              tier: 'soft',
              id: `D${softCounter}`,
              instruction: trimmedInner,
              inlineAnchorOffset: plotBuf.length,
              rawText,
              span,
            });
          }
        }

        directiveStart = -1;
        directiveInner = '';
      } else {
        directiveInner += close;
      }
      i += closeLen;
      continue;
    }

    // Normal character
    if (depth === 0) {
      plotBuf += rawInput[i];
    } else {
      directiveInner += rawInput[i];
    }
    i += 1;
  }

  // Unclosed directive at EOF
  if (depth > 0 && directiveStart >= 0) {
    diagnostics.push({
      severity: 'error',
      code: 'UNCLOSED_DIRECTIVE',
      message: `指令符 “${open}” 未闭合，请补全 “${close}” 或使用 \\${open} 转义为普通正文。`,
      span: { start: directiveStart, end: len },
    });
  }

  // Normalize leading/trailing whitespace on plotGuidance while preserving internal paragraph breaks
  const leadingTrimMatch = plotBuf.match(/^[\s\u3000]*/);
  const leadingTrimLen = leadingTrimMatch ? leadingTrimMatch[0].length : 0;
  const plotGuidance = plotBuf
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Adjust soft directive inlineAnchorOffset relative to trimmed plotGuidance
  for (let idx = 0; idx < softDirectives.length; idx++) {
    const rawOffset = softAnchorRawOffsets[idx] ?? 0;
    const adjusted = Math.max(0, Math.min(plotGuidance.length, rawOffset - leadingTrimLen));
    softDirectives[idx].inlineAnchorOffset = adjusted;
  }

  const intent = inferExecutionIntent(plotGuidance, hardDirectives, softDirectives);
  const hasError = diagnostics.some((d) => d.severity === 'error');
  const hasAnyContent =
    plotGuidance.length > 0 || hardDirectives.length > 0 || softDirectives.length > 0;

  const canSubmitDirectly =
    !hasError && hasAnyContent && intent !== 'AMBIGUOUS_PURE_DIRECTIVE';

  return {
    rawInput,
    plotGuidance,
    hardDirectives,
    softDirectives,
    diagnostics,
    intent,
    canSubmitDirectly,
  };
}

export interface DirectiveOverrides {
  targetWords?: number;
  pinnedCastNames: string[];
  unpinnedCastNames: string[];
  povLock?: string;
  modelOverride?: string;
  temperatureOverride?: number;
  topPOverride?: number;
  bannedWords: string[];
  actionHint?: {
    action: 'continue' | 'rewrite' | 'expand' | 'condense';
    detail?: unknown;
  };
  /** Merged persistent scene-level directives (for persisting back to Book.sceneScopedDirectives) */
  mergedSceneDirectives: HardDirectiveNode[];
}

const POV_CLEAR_TOKENS = new Set(['解锁', '清除', '取消', '无', 'off', 'none', 'unlock', 'reset']);

const SCALAR_SCENE_COMMANDS = new Set<HardCommandName>([
  'word_count',
  'pov_lock',
  'model',
  'temperature',
  'top_p',
]);

/**
 * Resolves effective execution overrides by merging persistent `sceneScopedDirectives`
 * with current-turn `ast.hardDirectives` (turn directives override scene directives).
 */
export function extractDirectiveOverrides(
  ast: ParsedTurnAST,
  sceneScopedDirectives: HardDirectiveNode[] = [],
): DirectiveOverrides {
  let targetWords: number | undefined;
  const pinnedSet = new Set<string>();
  const unpinnedSet = new Set<string>();
  let povLock: string | undefined;
  let modelOverride: string | undefined;
  let temperatureOverride: number | undefined;
  let topPOverride: number | undefined;
  const bannedSet = new Set<string>();
  let actionHint: DirectiveOverrides['actionHint'];

  const allInOrder: HardDirectiveNode[] = [
    ...sceneScopedDirectives,
    ...ast.hardDirectives,
  ];

  for (const node of allInOrder) {
    switch (node.command) {
      case 'word_count':
        if (typeof node.normalizedValue === 'number') {
          targetWords = node.normalizedValue;
        }
        break;
      case 'cast_pin':
        if (Array.isArray(node.normalizedValue)) {
          for (const name of node.normalizedValue) {
            if (typeof name === 'string' && name) {
              pinnedSet.add(name);
              unpinnedSet.delete(name);
            }
          }
        }
        break;
      case 'cast_unpin':
        if (Array.isArray(node.normalizedValue)) {
          for (const name of node.normalizedValue) {
            if (typeof name === 'string' && name) {
              unpinnedSet.add(name);
              pinnedSet.delete(name);
            }
          }
        }
        break;
      case 'pov_lock':
        if (typeof node.normalizedValue === 'string') {
          const v = node.normalizedValue.trim();
          povLock = POV_CLEAR_TOKENS.has(v.toLowerCase()) ? undefined : v;
        }
        break;
      case 'model':
        if (typeof node.normalizedValue === 'string' && node.normalizedValue.trim()) {
          modelOverride = node.normalizedValue.trim();
        }
        break;
      case 'temperature':
        if (typeof node.normalizedValue === 'number') {
          temperatureOverride = node.normalizedValue;
        }
        break;
      case 'top_p':
        if (typeof node.normalizedValue === 'number') {
          topPOverride = node.normalizedValue;
        }
        break;
      case 'ban_words':
        if (Array.isArray(node.normalizedValue)) {
          for (const w of node.normalizedValue) {
            if (typeof w === 'string' && w) {
              bannedSet.add(w);
            }
          }
        }
        break;
      case 'action_continue':
        actionHint = { action: 'continue', detail: node.normalizedValue };
        if (
          typeof node.normalizedValue === 'object' &&
          node.normalizedValue !== null &&
          'targetWords' in node.normalizedValue &&
          typeof (node.normalizedValue as { targetWords?: unknown }).targetWords === 'number'
        ) {
          targetWords = (node.normalizedValue as { targetWords: number }).targetWords;
        }
        break;
      case 'action_rewrite':
        actionHint = { action: 'rewrite', detail: node.normalizedValue };
        break;
      case 'action_expand':
        actionHint = { action: 'expand', detail: node.normalizedValue };
        break;
      case 'action_condense':
        actionHint = { action: 'condense', detail: node.normalizedValue };
        break;
    }
  }

  // Merge persistent `scope === 'scene'` directives cleanly
  const mergedSceneDirectives: HardDirectiveNode[] = [...sceneScopedDirectives];
  for (const node of ast.hardDirectives) {
    if (node.scope !== 'scene') continue;

    if (SCALAR_SCENE_COMMANDS.has(node.command)) {
      const existingIdx = mergedSceneDirectives.findIndex((d) => d.command === node.command);
      if (node.command === 'pov_lock' && typeof node.normalizedValue === 'string' && POV_CLEAR_TOKENS.has(node.normalizedValue.trim().toLowerCase())) {
        if (existingIdx >= 0) mergedSceneDirectives.splice(existingIdx, 1);
      } else if (existingIdx >= 0) {
        mergedSceneDirectives[existingIdx] = node;
      } else {
        mergedSceneDirectives.push(node);
      }
    } else if (node.command === 'ban_words' || node.command === 'cast_pin' || node.command === 'cast_unpin') {
      mergedSceneDirectives.push(node);
    }
  }

  return {
    targetWords,
    pinnedCastNames: Array.from(pinnedSet),
    unpinnedCastNames: Array.from(unpinnedSet),
    povLock,
    modelOverride,
    temperatureOverride,
    topPOverride,
    bannedWords: Array.from(bannedSet),
    actionHint,
    mergedSceneDirectives,
  };
}
