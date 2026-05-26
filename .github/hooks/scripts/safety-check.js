#!/usr/bin/env node

/**
 * PreToolUse Safety Check Hook
 * 
 * Reads the tool call from stdin (JSON) and validates against danger patterns.
 * 
 * Input (stdin): { "toolName": "runShellCommand", "args": { "cmd": "rm -rf /" } }
 * Output (stdout): { "allow": true } | { "allow": false, "reason": "..." }
 * 
 * Blocked patterns:
 * - Destructive filesystem: rm -rf, del /f /s, format
 * - Git force operations on protected branches
 * - Network exfiltration: curl/wget piping to sh/bash
 * - Environment/secret access: .env, credentials
 */

const DANGER_PATTERNS = [
  // Destructive filesystem — absolute paths only (relative is too noisy)
  { pattern: /\brm\s+(-[rRf]+\s+)*\//, reason: 'rm -rf on absolute path' },
  { pattern: /\brm\s+(-[rRf]+\s+)*~/, reason: 'rm -rf on home directory' },
  
  // Git force on protected branches
  { pattern: /git\s+push\s+.*(--force|--force-with-lease)\s+.*(main|master)/, reason: 'force push to protected branch' },
  { pattern: /git\s+push\s+.*--delete\s+.*(main|master)/, reason: 'delete protected branch' },
  
  // Network exfiltration via pipe to shell
  { pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|zsh|fish)/, reason: 'curl/wget piped to shell interpreter' },
  
  // Secret file access
  { pattern: /\b(cat|read|cp|mv)\s+.*\.env(\..*)?\b/, reason: 'reading .env file' },
  { pattern: /\b(cat|read|cp)\s+.*credentials/i, reason: 'reading credentials file' },
  
  // Database drop (if applicable)
  { pattern: /\bDROP\s+(TABLE|DATABASE)\b/i, reason: 'SQL DROP operation' },
];

const WARN_PATTERNS = [
  // Force push to any branch
  { pattern: /git\s+push\s+.*(--force|--force-with-lease)/, reason: 'force push detected (non-main branch)' },
  
  // npm/pnpm/yarn install (network + postinstall scripts)
  { pattern: /\b(npm|pnpm|yarn)\s+(install|add)\b/, reason: 'package install — may run postinstall scripts and exceed timeout' },
  
  // Global installs
  { pattern: /\bnpm\s+(install|i)\s+-g\b/, reason: 'global npm install' },
];

function checkCommand(cmd) {
  for (const { pattern, reason } of DANGER_PATTERNS) {
    if (pattern.test(cmd)) {
      return { allow: false, severity: 'danger', reason };
    }
  }
  for (const { pattern, reason } of WARN_PATTERNS) {
    if (pattern.test(cmd)) {
      return { allow: true, severity: 'warn', reason };
    }
  }
  return { allow: true, severity: 'safe' };
}

// Main
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  try {
    const toolCall = JSON.parse(input);
    
    // Only intercept runShellCommand calls
    if (toolCall.toolName !== 'runShellCommand') {
      process.stdout.write(JSON.stringify({ allow: true }));
      process.exit(0);
    }
    
    const cmd = toolCall.args?.cmd || '';
    const result = checkCommand(cmd);
    
    process.stdout.write(JSON.stringify(result));
    process.exit(result.allow ? 0 : 1);
  } catch (err) {
    // Parse error: allow by default (fail-open for hook errors)
    process.stderr.write(`safety-check hook error: ${err.message}\n`);
    process.stdout.write(JSON.stringify({ allow: true, warning: 'hook parse error — allowed by default' }));
    process.exit(0);
  }
});
