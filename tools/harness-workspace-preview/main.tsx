import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import HarnessWorkspace from '../../src/components/harness-workspace/HarnessWorkspace';
import { emptyWorkspace, unavailableConversation, type ConversationState, type SendRequest } from '../../src/components/harness-workspace/contracts';
import { previewConversation, previewData } from './fixtures';
import './preview.css';

function Preview() {
  const [mode, setMode] = useState<'ready' | 'unavailable' | 'error'>('ready');
  const [dark, setDark] = useState(false);
  const [notice, setNotice] = useState('');
  const [conversation, setConversation] = useState<ConversationState>(previewConversation);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  useEffect(() => {
    const clicked = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest('a');
      if (anchor?.getAttribute('href')?.startsWith('/admin')) {
        event.preventDefault();
        setNotice('这是界面预览；正式工作台会打开对应的原业务页面。');
      }
    };
    document.addEventListener('click', clicked, true);
    return () => document.removeEventListener('click', clicked, true);
  }, []);
  async function send(request: SendRequest) {
    const now = new Date().toISOString();
    setConversation((current) => ({ ...current, messages: [
      ...current.messages,
      { id: request.clientMessageId, role: 'user', text: request.text, createdAt: now, references: request.reference ? [request.reference] : [] },
      { id: request.clientMessageId + '-demo', role: 'assistant', text: '已展示这条示例消息。本预览不调用模型，也不执行业务操作。正式接入后，主管会在同一会话里处理并回复。', createdAt: now },
    ] }));
    return { state: 'accepted' as const };
  }
  return <>
    <header className="preview-controls"><strong>LIBEREAL · 工作台预览</strong><div>
      <label>展示状态 <select aria-label="预览数据状态" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}><option value="ready">完整示例</option><option value="unavailable">未接入状态</option><option value="error">读取失败</option></select></label>
      <button type="button" onClick={() => setDark(!dark)}>{dark ? '浅色模式' : '深色模式'}</button>
    </div></header>
    <HarnessWorkspace scopeKey={'synthetic-preview:' + mode} data={mode === 'ready' ? previewData : emptyWorkspace(mode)}
      conversation={mode === 'ready' ? conversation : unavailableConversation} conversationActions={mode === 'ready' ? { send } : undefined}
      onRefresh={() => { setMode('ready'); setNotice('已恢复合成示例数据，未读取真实业务。'); }}
      operatorName="预览用户" preview />
    {notice && <div role="status" className="preview-toast">{notice}<button type="button" aria-label="关闭预览提示" onClick={() => setNotice('')}>×</button></div>}
  </>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
