// How the agent is named to people (CLI and UI); the AgentKind value is 'claude-code'.
export const claudeCodeDisplayName = 'Claude Code';

/**
 * The prompt box of the agent's VS Code extension (decision 0025): the link `<prefix><text>`, the
 * text URI-encoded, opens the box with the text in it and sends nothing. An encoded link longer than
 * `maxLength` characters is not offered; the text is only copied.
 */
export const claudeCodePromptLink = {
  prefix: 'vscode://anthropic.claude-code/open?prompt=',
  maxLength: 8000,
} as const;
