#!/usr/bin/env node

/**
 * SessionStart Context Injection Hook
 * 
 * Reads project memory files and outputs a concise harness state summary
 * that is injected into the agent's context at session start.
 * 
 * Output (stdout): Markdown-formatted context block
 */

const fs = require('fs');
const path = require('path');

const WORKSPACE = process.env.WORKSPACE_ROOT || process.cwd();
const MEMORIES = path.join(WORKSPACE, '.github', 'memories', 'repo');
const RULES = path.join(WORKSPACE, '.copilot', 'rules');

function safeRead(filePath, maxLines = 50) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n').slice(0, maxLines);
    return lines.join('\n');
  } catch {
    return null;
  }
}

function buildContext() {
  const sections = [];

  // 1. Project Profile (first 20 lines)
  const profile = safeRead(path.join(MEMORIES, 'project-profile.md'), 20);
  if (profile) {
    sections.push('## 📋 项目画像\n' + profile);
  }

  // 2. Recent Evolution (last 3 log entries)
  const log = safeRead(path.join(MEMORIES, 'evolution-log.md'), 200);
  if (log) {
    const entries = log.split(/###\s+\[/).filter(Boolean);
    const recent = entries.slice(-3).map(e => '### [' + e).join('\n');
    if (recent) {
      sections.push('## 🧬 最近进化\n' + recent);
    }
  }

  // 3. Active Patterns (patterns with status "pattern" or "promoted")
  const patterns = safeRead(path.join(MEMORIES, 'patterns.md'), 200);
  if (patterns) {
    const activePatterns = patterns
      .split('## ')
      .filter(p => /\b(?:pattern|promoted)\b/.test(p) && !/\bstale\b/.test(p))
      .slice(0, 5);
    if (activePatterns.length > 0) {
      sections.push('## 📐 活跃模式\n' + activePatterns.map(p => '## ' + p).join('\n'));
    }
  }

  // 4. Harness Rules summary (list of always-load rules)
  try {
    if (fs.existsSync(RULES)) {
      const ruleFiles = fs.readdirSync(RULES).filter(f => f.endsWith('.md'));
      sections.push(`## 📜 规则文件 (${ruleFiles.length})\n` + 
        ruleFiles.map(f => `- ${f}`).join('\n'));
    }
  } catch {}

  if (sections.length === 0) {
    return '<!-- harness: no prior session data found; fresh start -->';
  }

  return '<!-- harness session context -->\n' + sections.join('\n\n---\n\n');
}

process.stdout.write(buildContext());
process.exit(0);
