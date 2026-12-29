import { Bot, Check, ChevronDown, Copy, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { formatDateHu } from '~/lib/labels'
import type { CreatedMcpTokenDto, McpTokenDto } from '~/lib/types'
import { createMcpTokenFn, revokeMcpTokenFn } from '~/server/auth.functions'

interface McpSettingsSectionProps {
  initialTokens: McpTokenDto[]
}

function buildAutoTokenName(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `AI Agent (${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())})`
}

function buildEnglishAgentPrompt(mcpEndpoint: string, token: string): string {
  const jsonConfig = JSON.stringify(
    {
      mcpServers: {
        receptesch: {
          type: 'http',
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  )

  return [
    'Add the Receptesch remote MCP server to my agent/environment so you can search, read, and save recipes to my account.',
    '',
    `Server name: receptesch`,
    `Transport: Streamable HTTP (type: "http")`,
    `URL: ${mcpEndpoint}`,
    `Header: Authorization: Bearer ${token}`,
    '',
    'JSON config (Cursor, Claude Desktop, VS Code, T3 Code, etc.):',
    '```json',
    jsonConfig,
    '```',
    '',
    'Or via Claude Code CLI:',
    '```bash',
    `claude mcp add --transport http receptesch "${mcpEndpoint}" --header "Authorization: Bearer ${token}"`,
    '```',
    '',
    'After adding it, verify the connection by calling `list_categories_and_tags`. When I ask you to add a recipe from a URL or notes, call `list_categories_and_tags` first to choose valid category/tag IDs and units, then call `create_recipe` (include `imageUrl` when a cover image is available).',
  ].join('\n')
}

export function McpSettingsSection({ initialTokens }: McpSettingsSectionProps) {
  const [tokens, setTokens] = useState<McpTokenDto[]>(initialTokens)
  const [activeToken, setActiveToken] = useState<CreatedMcpTokenDto | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [origin, setOrigin] = useState('https://receptesch.kir-dev.hu')

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const mcpEndpoint = `${origin}/mcp`
  const promptText = useMemo(
    () => buildEnglishAgentPrompt(mcpEndpoint, activeToken?.token ?? '<YOUR_RECEPTESCH_TOKEN>'),
    [mcpEndpoint, activeToken],
  )

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }

  const mintAndCopy = async (forceNew: boolean) => {
    setError(null)
    setBusy(true)
    try {
      let tokenObj = forceNew ? null : activeToken
      if (!tokenObj) {
        const created = await createMcpTokenFn({ data: { name: buildAutoTokenName() } })
        tokenObj = created
        setActiveToken(created)
        setTokens((prev) => [
          {
            id: created.id,
            name: created.name,
            tokenPrefix: created.tokenPrefix,
            lastUsedAt: created.lastUsedAt,
            createdAt: created.createdAt,
          },
          ...prev,
        ])
      }

      const fullPrompt = buildEnglishAgentPrompt(mcpEndpoint, tokenObj.token)
      const ok = await copyToClipboard(fullPrompt)
      if (ok) {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2600)
      } else {
        setShowPreview(true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült létrehozni az MCP tokent.')
    } finally {
      setBusy(false)
    }
  }

  const handleRevoke = async (token: McpTokenDto) => {
    if (!window.confirm(`Biztosan visszavonod a(z) "${token.name}" tokent?`)) return
    setError(null)
    try {
      await revokeMcpTokenFn({ data: { id: token.id } })
      setTokens((prev) => prev.filter((t) => t.id !== token.id))
      if (activeToken?.id === token.id) setActiveToken(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült visszavonni a tokent.')
    }
  }

  return (
    <section className="card form-stack">
      <div className="auth-header" style={{ marginBottom: 0 }}>
        <div className="brand-icon">
          <Bot size={20} />
        </div>
        <div>
          <h2 className="section-title">AI ügynök (MCP)</h2>
          <p className="muted-sm">
            Egy kattintással létrehoz egy tokent és vágólapra másolja az angol beállítási promptot,
            amit elég beillesztened az AI ügynöködnek (Claude, Cursor, Codex, T3 Code stb.).
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="mcp-primary-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void mintAndCopy(false)}
        >
          {copied ? (
            <>
              <Check size={16} /> Prompt másolva — illeszd be az ügynöködnek!
            </>
          ) : busy ? (
            'Token létrehozása...'
          ) : (
            <>
              <Copy size={16} /> MCP beállítási prompt másolása
            </>
          )}
        </button>

        {activeToken && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => void mintAndCopy(true)}
            title="Új külön token generálása egy másik ügynökhöz"
          >
            <RefreshCw size={14} /> Új token másik ügynökhöz
          </button>
        )}
      </div>

      <details
        className="mcp-preview-details"
        open={showPreview}
        onToggle={(e) => setShowPreview(e.currentTarget.open)}
      >
        <summary className="mcp-preview-summary">
          <ChevronDown size={14} /> Prompt előnézete
          {!activeToken && ' (kattints a fenti gombra a valós token beillesztéséhez)'}
        </summary>
        <pre className="generated-code-block" style={{ marginTop: 8 }}>
          <code>{promptText}</code>
        </pre>
      </details>

      {tokens.length > 0 && (
        <div className="mcp-token-list-wrap">
          <h3 className="section-subtitle">Aktív hozzáférési tokenek ({tokens.length})</h3>
          <div className="taxonomy-list">
            {tokens.map((t) => (
              <div key={t.id} className="taxonomy-item">
                <div className="taxonomy-row">
                  <div>
                    <strong>{t.name}</strong>{' '}
                    <code className="badge-subtle">{t.tokenPrefix}…</code>
                    <div className="muted-sm" style={{ marginTop: 2 }}>
                      Létrehozva: {formatDateHu(t.createdAt)}
                      {t.lastUsedAt
                        ? ` · Utoljára használva: ${formatDateHu(t.lastUsedAt)}`
                        : ' · Még nem használt'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void handleRevoke(t)}
                  >
                    <Trash2 size={13} /> Visszavonás
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
