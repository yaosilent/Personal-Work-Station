import { useEffect, useState } from 'react'
import { KeyRound, Sparkles } from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import { getSetting, SETTING_KEYS, setSetting } from '@/db/repositories/settings'
import { clearAiKey, readAiKey, saveAiKey } from '@/services/ai/key-store'
import {
  AI_PROVIDER_IDS,
  getAiProvider,
  parseAiConfig,
  type AiProviderConfig,
  type AiProviderId,
  type AiSuggestion,
} from '@/services/ai/provider'
import { useAsyncAction } from '@/hooks/useAsyncAction'

export function AiSettingsCard() {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [provider, setProvider] = useState<AiProviderId>('mock')
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1')
  const [model, setModel] = useState('gpt-4o-mini')
  const [apiKey, setApiKey] = useState('')
  const [suggestion, setSuggestion] = useState<AiSuggestion | null>(null)

  useEffect(() => {
    void Promise.all([
      getSetting<AiProviderId>(SETTING_KEYS.aiProvider, 'mock'),
      getSetting(SETTING_KEYS.aiBaseUrl, 'https://api.openai.com/v1'),
      getSetting(SETTING_KEYS.aiModel, 'gpt-4o-mini'),
    ]).then(([savedProvider, savedBaseUrl, savedModel]) => {
      if (AI_PROVIDER_IDS.includes(savedProvider)) setProvider(savedProvider)
      setBaseUrl(savedBaseUrl)
      setModel(savedModel)
    })
    setApiKey(readAiKey())
  }, [])

  const config = (): AiProviderConfig => ({
    provider,
    baseUrl,
    model,
    apiKey,
  })

  const handleSave = () =>
    run(async () => {
      try {
        const parsed = parseAiConfig(config())
        await Promise.all([
          setSetting(SETTING_KEYS.aiProvider, parsed.provider),
          setSetting(SETTING_KEYS.aiBaseUrl, parsed.baseUrl),
          setSetting(SETTING_KEYS.aiModel, parsed.model),
        ])
        saveAiKey(parsed.apiKey)
        toast('AI 配置已保存；密钥只在当前标签页有效')
      } catch (error) {
        toast(error instanceof Error ? error.message : '配置不合法', { tone: 'error' })
      }
    })

  const handleTest = () =>
    run(async () => {
      try {
        const parsed = parseAiConfig(config())
        saveAiKey(parsed.apiKey)
        const result = await getAiProvider(parsed.provider).complete(parsed, {
          system: '你是学习助手，只给简短建议，不修改任何学习状态。',
          prompt: '用一句话说明“番茄钟记录的是实际投入，不是计划完成”。',
          maxTokens: 120,
        })
        setSuggestion(result)
        toast(result.isMock ? 'Mock 已返回结果（未联网）' : '连接成功')
      } catch (error) {
        setSuggestion(null)
        toast(error instanceof Error ? error.message : '测试失败', { tone: 'error' })
      }
    })

  return (
    <section className="card card-pad" aria-labelledby="ai-heading">
      <div className="card-head">
        <div>
          <h2 id="ai-heading" className="card-title">
            AI 辅助（可选）
          </h2>
          <p className="card-sub">
            MVP 只提供接口边界与 Mock；AI 不会自动改计划，也不会直接写掌握度。
          </p>
        </div>
        <Sparkles aria-hidden="true" className="push muted" size={18} />
      </div>

      <div className="form-grid">
        <div className="field">
          <label className="label" htmlFor="ai-provider">
            提供方
          </label>
          <select
            id="ai-provider"
            className="select"
            value={provider}
            onChange={(event) => setProvider(event.target.value as AiProviderId)}
          >
            <option value="mock">本地 Mock（不联网）</option>
            <option value="openai-compatible">OpenAI 兼容接口（BYOK）</option>
          </select>
        </div>

        {provider === 'openai-compatible' && (
          <>
            <div className="field">
              <label className="label" htmlFor="ai-base-url">
                Base URL
              </label>
              <input
                id="ai-base-url"
                className="input"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://api.openai.com/v1"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="ai-model">
                模型
              </label>
              <input
                id="ai-model"
                className="input"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="gpt-4o-mini"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="ai-key">
                API Key
              </label>
              <input
                id="ai-key"
                className="input"
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="只保存在当前标签页"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </>
        )}
      </div>

      <div className="banner" role="note">
        <KeyRound aria-hidden="true" size={16} />
        <div>
          密钥只放在当前标签页的 sessionStorage，关闭标签页即失效，不会写进 IndexedDB 或
          `.studybox`。请求会携带你填写的最小上下文；浏览器直连可能被 CORS 拦截。
        </div>
      </div>

      <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy}>
          保存配置
        </button>
        <button type="button" className="btn btn-ghost" onClick={handleTest} disabled={busy}>
          {busy ? '请求中…' : '测试连接'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            clearAiKey()
            setApiKey('')
            toast('已清除当前标签页中的密钥')
          }}
          disabled={busy}
        >
          清除密钥
        </button>
      </div>

      {suggestion && (
        <div className="banner" role="status" style={{ marginTop: 12 }}>
          <Sparkles aria-hidden="true" size={16} />
          <div>
            <strong>
              {suggestion.isMock ? 'Mock 结果' : '模型结果'} · {suggestion.model}
            </strong>
            <p style={{ margin: '6px 0 0' }}>{suggestion.text}</p>
            <p className="field-hint" style={{ margin: '6px 0 0' }}>
              仅供参考；不会写入任务、复习计划或掌握度。
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
