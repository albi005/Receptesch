import { Bot, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { formatDateHu } from '~/lib/labels'
import type { CreatedMcpTokenDto, McpTokenDto } from '~/lib/types'
import { createMcpTokenFn, revokeMcpTokenFn } from '~/server/auth.functions'

interface McpSettingsSectionProps {
  initialTokens: McpTokenDto[]
}

export function McpSettingsSection({ initialTokens }: McpSettingsSectionProps) {
  const [tokens, setTokens] = useState<McpTokenDto[]>(initialTokens)
  const [tokenName, setTokenName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createdToken, setCreatedToken] = useState<CreatedMcpTokenDto | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [origin, setOrigin] = useState('https://receptesch.kir-dev.hu')

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const mcpEndpoint = `${origin}/mcp`
  const tokenPlaceholder = createdToken?.token ?? 'rcp_IDE_MASOLD_A_TOKENED'

  const mcpJsonConfig = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            receptesch: {
              type: 'http',
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${tokenPlaceholder}`,
              },
            },
          },
        },
        null,
        2,
      ),
    [mcpEndpoint, tokenPlaceholder],
  )

  const agentPrompt = useMemo(
    () =>
      `Add hozzá a Receptesch MCP szervert a következő beállításokkal:\n` +
      `- Típus: Streamable HTTP (remote MCP)\n` +
      `- URL: ${mcpEndpoint}\n` +
      `- Header: Authorization: Bearer ${tokenPlaceholder}\n\n` +
      `Ezután használd a list_categories_and_tags és create_recipe eszközöket, amikor receptet kérek hozzáadni egy URL-ből vagy leírásból.`,
    [mcpEndpoint, tokenPlaceholder],
  )

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!tokenName.trim()) return
    setError(null)
    setCreating(true)
    try {
      const created = await createMcpTokenFn({ data: { name: tokenName.trim() } })
      setCreatedToken(created)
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
      setTokenName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült létrehozni a tokent.')
    } finally {
      setCreating(false)
    }
  }

  const handleRevoke = async (token: McpTokenDto) => {
    if (!window.confirm(`Biztosan visszavonod a(z) "${token.name}" MCP tokent?`)) return
    setError(null)
    try {
      await revokeMcpTokenFn({ data: { id: token.id } })
      setTokens((prev) => prev.filter((t) => t.id !== token.id))
      if (createdToken?.id === token.id) setCreatedToken(null)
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
          <h2 className="section-title">MCP integráció (AI ügynökök)</h2>
          <p className="muted-sm">
            Hozz létre hozzáférési tokent, amivel az AI ügynököd közvetlenül kereshet, olvashat és új
            recepteket adhat hozzá a Receptesch fiókodhoz (pl. egy weboldal URL-je alapján).
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form className="inline-add-form" onSubmit={(e) => void handleCreate(e)}>
        <input
          type="text"
          required
          minLength={2}
          maxLength={64}
          value={tokenName}
          onChange={(e) => setTokenName(e.target.value)}
          placeholder="Új token neve (pl. Claude Desktop, T3 Code, Cursor)..."
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={creating}>
          <Plus size={15} /> {creating ? 'Létrehozás...' : 'Token létrehozása'}
        </button>
      </form>

      {createdToken && (
        <div className="mcp-new-token-box">
          <div className="mcp-new-token-head">
            <strong>
              <KeyRound size={14} /> Új token létrehozva ({createdToken.name})
            </strong>
            <span className="muted-sm">Csak most látható — másold el biztos helyre!</span>
          </div>
          <div className="mcp-token-copy-row">
            <code>{createdToken.token}</code>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void copyText('token', createdToken.token)}
            >
              {copiedKey === 'token' ? <Check size={14} /> : <Copy size={14} />}{' '}
              {copiedKey === 'token' ? 'Másolva!' : 'Másolás'}
            </button>
          </div>
        </div>
      )}

      {tokens.length > 0 ? (
        <div className="taxonomy-list">
          {tokens.map((t) => (
            <div key={t.id} className="taxonomy-item">
              <div className="taxonomy-row">
                <div>
                  <strong>{t.name}</strong>{' '}
                  <code className="badge-subtle">{t.tokenPrefix}…</code>
                  <div className="muted-sm" style={{ marginTop: 2 }}>
                    Létrehozva: {formatDateHu(t.createdAt)}
                    {t.lastUsedAt ? ` · Utoljára használva: ${formatDateHu(t.lastUsedAt)}` : ' · Még nem használt'}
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
      ) : (
        <p className="muted-sm">Még nincs létrehozott MCP tokened.</p>
      )}

      <div className="mcp-instructions-box">
        <div className="card-header-row" style={{ marginBottom: 8 }}>
          <div>
            <h3 className="section-subtitle">Ügynöknek küldhető beállítási útmutató</h3>
            <p className="muted-sm">
              Másold be az alábbi szöveget az AI ügynöködnek, vagy add hozzá a JSON konfigurációt.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void copyText('prompt', agentPrompt)}
          >
            {copiedKey === 'prompt' ? <Check size={14} /> : <Copy size={14} />}{' '}
            {copiedKey === 'prompt' ? 'Másolva!' : 'Utasítás másolása'}
          </button>
        </div>
        <pre className="generated-code-block">
          <code>{agentPrompt}</code>
        </pre>

        <div className="card-header-row" style={{ marginTop: 12, marginBottom: 8 }}>
          <h3 className="section-subtitle">MCP JSON konfiguráció (Claude / Cursor / MCP kliensek)</h3>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void copyText('json', mcpJsonConfig)}
          >
            {copiedKey === 'json' ? <Check size={14} /> : <Copy size={14} />}{' '}
            {copiedKey === 'json' ? 'Másolva!' : 'JSON másolása'}
          </button>
        </div>
        <pre className="generated-code-block">
          <code>{mcpJsonConfig}</code>
        </pre>
      </div>
    </section>
  )
}
