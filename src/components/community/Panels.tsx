'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { FlaskConical, Send, Edit, Trash2, FileText, ExternalLink, Plus, Beaker } from 'lucide-react';
import { UserRecipe, ProtocolContent, RecipeContent, STATUS_CONFIG } from './types';
import ProtocolEditor from './ProtocolEditor';
import RecipeEditor from './RecipeEditor';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { EmptyState, RelativeTime, StatusDot } from '@/components/ui';

const recipeStatusTone = { draft: 'neutral', pending: 'warning', approved: 'success', rejected: 'error' } as const;
const recipeFilters = { all: '全部', draft: '草稿', pending: '待审核', approved: '已批准', rejected: '已拒绝' } as const;

export function ProtocolsPanel() {
  const { data: session, status } = useSession();
  const viewerId = status === 'authenticated' ? session?.user?.id : undefined;
  if (!viewerId) return <AccountRecordLoading inline />;
  return <PersonalProtocols key={viewerId} viewerId={viewerId} />;
}

function PersonalProtocols({ viewerId }: { viewerId: string }) {
  const [recipes, setRecipes] = useState<UserRecipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'draft' | 'pending' | 'approved' | 'rejected'>('all');
  const [editing, setEditing] = useState<UserRecipe | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const scope = !showEditor && !loading
    ? JSON.stringify([viewerId, filter, recipes.map(({ id, status, updatedAt }) => [id, status, updatedAt])])
    : null;
  const { requestConfirmation, confirmation } = useAccountConfirmation(scope);
  const { showNotice, clearNotice, notice } = useAccountNotice();

  const fetchRecipes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type: 'protocol' });
      if (filter !== 'all') params.set('status', filter);
      const res = await fetch(`/api/user/recipes?${params}`);
      if (res.ok) {
        const data = await res.json();
        setRecipes(data.recipes || []);
      }
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { fetchRecipes(); }, [fetchRecipes]);

  const drafts = recipes.filter(r => r.status === 'draft');

  const handleSave = async (data: { name: string; description: string; content: ProtocolContent; submit: boolean }) => {
    clearNotice();
    try {
      if (editing) {
        const status = data.submit ? 'pending' : 'draft';
        const res = await fetch(`/api/user/recipes?id=${editing.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, description: data.description, content: data.content, status }),
        });
        if (!res.ok) throw new Error('保存失败');
      } else {
        const status = data.submit ? 'pending' : 'draft';
        const res = await fetch('/api/user/recipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'protocol', name: data.name, description: data.description, content: data.content, status }),
        });
        if (!res.ok) throw new Error('保存失败');
      }
      setShowEditor(false);
      setEditing(null);
      await fetchRecipes();
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '保存失败');
    }
  };

  const handleDelete = (id: string) => {
    requestConfirmation({
      title: '删除实验方案？',
      description: '删除后无法恢复。',
      variant: 'destructive',
      confirmLabel: '删除',
      failureMessage: '删除失败，请稍后重试。',
      async perform(isCurrent) {
        const response = await fetch(`/api/user/recipes?id=${id}`, { method: 'DELETE' });
        if (!response.ok) throw new Error('删除失败');
        if (isCurrent()) await fetchRecipes();
      },
    });
  };

  const handleSubmit = (id: string) => {
    requestConfirmation({
      title: '提交审核？',
      description: '提交后将进入待审核状态。',
      confirmLabel: '提交审核',
      failureMessage: '提交审核失败，请稍后重试。',
      async perform(isCurrent) {
        const response = await fetch('/api/user/recipes/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        });
        if (!response.ok) throw new Error('提交审核失败');
        if (isCurrent()) await fetchRecipes();
      },
    });
  };

  const handleEdit = (recipe: UserRecipe) => {
    setEditing(recipe);
    setShowEditor(true);
  };

  const handleNew = () => {
    setEditing(null);
    setShowEditor(true);
  };

  const handleCancel = () => {
    setShowEditor(false);
    setEditing(null);
  };

  const loadDraft = (draftId: string) => {
    const draft = recipes.find(r => r.id === draftId);
    if (draft) {
      setEditing(draft);
    }
  };

  if (showEditor) {
    return (
      <>
        {notice}
        <ProtocolEditor
          recipeId={editing?.id}
          initialContent={editing?.content as ProtocolContent}
          initialName={editing?.name}
          initialDescription={editing?.description}
          onSave={handleSave}
          onCancel={handleCancel}
          drafts={drafts.filter(d => d.id !== editing?.id).map(d => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, content: d.content as ProtocolContent }))}
          onLoadDraft={loadDraft}
        />
      </>
    );
  }

  return (
    <div className="space-y-4">
      {notice}
      {confirmation}
      <div className={`${uiSurfaces.panel} rounded-brand p-4 shadow-[var(--shadow-panel-strong)]`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FlaskConical className="text-brand-500" size={22} />
            <div>
              <h2 className={`text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>我的实验方案</h2>
              <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                创建、编辑并分享您的实验方案。公开页面仅在管理员审核通过后匿名展示（不公开姓名、微信号或头像），请勿提交患者隐私、临床数据、人类遗传资源或涉密研究信息。
              </p>
            </div>
          </div>
          <button
            onClick={handleNew}
            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-4 py-2 text-[length:var(--type-body)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
          >
            <Plus size={14} /> 新建实验方案
          </button>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {(Object.keys(recipeFilters) as (keyof typeof recipeFilters)[]).map(f => {
          return (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-[44px] rounded-full px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                filter === f
                  ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                  : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.border}`
              }`}
            >
              {recipeFilters[f]}
            </button>
          );
        })}
      </div>

      {loading ? (
        <AccountRecordLoading inline />
      ) : recipes.length === 0 ? (
        <EmptyState title="还没有实验方案" icon={<FileText size={20} />} secondaryAction={{ label: '立即创建', onClick: handleNew }} className={`rounded-brand ${uiSurfaces.panel}`} />
      ) : (
        <div className="space-y-3">
          {recipes.map(recipe => {
            const content = recipe.content as ProtocolContent;
            const statusCfg = STATUS_CONFIG[recipe.status];
            return (
              <div key={recipe.id} className={`${uiSurfaces.panel} rounded-brand p-5 shadow-[var(--shadow-panel)]`}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className={`break-words text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>{recipe.name}</h3>
                      <StatusDot label={statusCfg.label} tone={recipeStatusTone[recipe.status]} />
                    </div>
                    <p className={`mb-2 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                      {content.category} · {content.difficulty} · {content.duration || '未填写'}
                    </p>
                    {recipe.description && (
                      <p className={`mb-2 line-clamp-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>{recipe.description}</p>
                    )}
                    {recipe.status === 'rejected' && recipe.rejectionReason && (
                      <p className="text-[length:var(--type-meta)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)] dark:text-red-200 px-2 py-1 rounded mb-2">
                        拒绝原因：{recipe.rejectionReason}
                      </p>
                    )}
                    <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                      更新于 <RelativeTime value={recipe.updatedAt} />
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col">
                    {(recipe.status === 'draft' || recipe.status === 'rejected') && (
                      <>
                        <button
                          onClick={() => handleEdit(recipe)}
                          className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                        >
                          <Edit size={12} /> 编辑
                        </button>
                        {recipe.status === 'draft' && (
                          <button
                            onClick={() => handleSubmit(recipe.id)}
                            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.statusSuccess} ${uiSurfaces.focusRing}`}
                          >
                            <Send size={12} /> 提交审核
                          </button>
                        )}
                        {recipe.status === 'rejected' && (
                          <button
                            onClick={() => handleEdit(recipe)}
                            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                          >
                            <Edit size={12} /> 修改重提
                          </button>
                        )}
                      </>
                    )}
                    {recipe.status === 'approved' && (
                      <a
                        href={`/protocols/user/${recipe.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ExternalLink size={12} /> 查看公开页
                      </a>
                    )}
                    <button
                      onClick={() => handleDelete(recipe.id)}
                      className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] dark:hover:text-red-200 hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}
                    >
                      <Trash2 size={12} /> 删除
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RecipesPanel() {
  const { data: session, status } = useSession();
  const viewerId = status === 'authenticated' ? session?.user?.id : undefined;
  if (!viewerId) return <AccountRecordLoading inline />;
  return <PersonalRecipes key={viewerId} viewerId={viewerId} />;
}

function PersonalRecipes({ viewerId }: { viewerId: string }) {
  const [recipes, setRecipes] = useState<UserRecipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'draft' | 'pending' | 'approved' | 'rejected'>('all');
  const [editing, setEditing] = useState<UserRecipe | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const scope = !showEditor && !loading
    ? JSON.stringify([viewerId, filter, recipes.map(({ id, status, updatedAt }) => [id, status, updatedAt])])
    : null;
  const { requestConfirmation, confirmation } = useAccountConfirmation(scope);
  const { showNotice, clearNotice, notice } = useAccountNotice();

  const fetchRecipes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type: 'buffer' });
      if (filter !== 'all') params.set('status', filter);
      const res = await fetch(`/api/user/recipes?${params}`);
      if (res.ok) {
        const data = await res.json();
        setRecipes(data.recipes || []);
      }
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { fetchRecipes(); }, [fetchRecipes]);

  const drafts = recipes.filter(r => r.status === 'draft');

  const handleSave = async (data: { name: string; description: string; content: RecipeContent; submit: boolean }) => {
    clearNotice();
    try {
      if (editing) {
        const status = data.submit ? 'pending' : 'draft';
        const res = await fetch(`/api/user/recipes?id=${editing.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, description: data.description, content: data.content, status }),
        });
        if (!res.ok) throw new Error('保存失败');
      } else {
        const status = data.submit ? 'pending' : 'draft';
        const res = await fetch('/api/user/recipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'buffer', name: data.name, description: data.description, content: data.content, status }),
        });
        if (!res.ok) throw new Error('保存失败');
      }
      setShowEditor(false);
      setEditing(null);
      await fetchRecipes();
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '保存失败');
    }
  };

  const handleDelete = (id: string) => {
    requestConfirmation({
      title: '删除配方？',
      description: '删除后无法恢复。',
      variant: 'destructive',
      confirmLabel: '删除',
      failureMessage: '删除失败，请稍后重试。',
      async perform(isCurrent) {
        const response = await fetch(`/api/user/recipes?id=${id}`, { method: 'DELETE' });
        if (!response.ok) throw new Error('删除失败');
        if (isCurrent()) await fetchRecipes();
      },
    });
  };

  const handleSubmit = (id: string) => {
    requestConfirmation({
      title: '提交审核？',
      description: '提交后将进入待审核状态。',
      confirmLabel: '提交审核',
      failureMessage: '提交审核失败，请稍后重试。',
      async perform(isCurrent) {
        const response = await fetch('/api/user/recipes/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        });
        if (!response.ok) throw new Error('提交审核失败');
        if (isCurrent()) await fetchRecipes();
      },
    });
  };

  const handleEdit = (recipe: UserRecipe) => {
    setEditing(recipe);
    setShowEditor(true);
  };

  const handleNew = () => {
    setEditing(null);
    setShowEditor(true);
  };

  const handleCancel = () => {
    setShowEditor(false);
    setEditing(null);
  };

  const loadDraft = (draftId: string) => {
    const draft = recipes.find(r => r.id === draftId);
    if (draft) {
      setEditing(draft);
    }
  };

  if (showEditor) {
    return (
      <>
        {notice}
        <RecipeEditor
          recipeId={editing?.id}
          initialContent={editing?.content as RecipeContent}
          initialName={editing?.name}
          initialDescription={editing?.description}
          onSave={handleSave}
          onCancel={handleCancel}
          drafts={drafts.filter(d => d.id !== editing?.id).map(d => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, content: d.content as RecipeContent }))}
          onLoadDraft={loadDraft}
        />
      </>
    );
  }

  return (
    <div className="space-y-4">
      {notice}
      {confirmation}
      <div className={`${uiSurfaces.panel} rounded-brand p-4 shadow-[var(--shadow-panel-strong)]`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Beaker className="text-brand-500" size={22} />
            <div>
              <h2 className={`text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>我的配方</h2>
              <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                创建、编辑并分享您的缓冲液/试剂配方。公开页面仅在管理员审核通过后匿名展示（不公开姓名、微信号或头像），请勿提交患者隐私、临床数据、人类遗传资源或涉密研究信息。
              </p>
            </div>
          </div>
          <button
            onClick={handleNew}
            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-4 py-2 text-[length:var(--type-body)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
          >
            <Plus size={14} /> 新建配方
          </button>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {(Object.keys(recipeFilters) as (keyof typeof recipeFilters)[]).map(f => {
          return (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-[44px] rounded-full px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                filter === f
                  ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                  : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.border}`
              }`}
            >
              {recipeFilters[f]}
            </button>
          );
        })}
      </div>

      {loading ? (
        <AccountRecordLoading inline />
      ) : recipes.length === 0 ? (
        <EmptyState title="还没有配方" icon={<Beaker size={20} />} secondaryAction={{ label: '立即创建', onClick: handleNew }} className={`rounded-brand ${uiSurfaces.panel}`} />
      ) : (
        <div className="space-y-3">
          {recipes.map(recipe => {
            const content = recipe.content as RecipeContent;
            const statusCfg = STATUS_CONFIG[recipe.status];
            return (
              <div key={recipe.id} className={`${uiSurfaces.panel} rounded-brand p-5 shadow-[var(--shadow-panel)]`}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className={`break-words text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>{recipe.name}</h3>
                      <StatusDot label={statusCfg.label} tone={recipeStatusTone[recipe.status]} />
                    </div>
                    <p className={`mb-2 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                      {content.category} · {content.components.length} 种组分
                    </p>
                    {recipe.description && (
                      <p className={`mb-2 line-clamp-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>{recipe.description}</p>
                    )}
                    {recipe.status === 'rejected' && recipe.rejectionReason && (
                      <p className="text-[length:var(--type-meta)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)] dark:text-red-200 px-2 py-1 rounded mb-2">
                        拒绝原因：{recipe.rejectionReason}
                      </p>
                    )}
                    <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                      更新于 <RelativeTime value={recipe.updatedAt} />
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col">
                    {(recipe.status === 'draft' || recipe.status === 'rejected') && (
                      <>
                        <button
                          onClick={() => handleEdit(recipe)}
                          className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                        >
                          <Edit size={12} /> {recipe.status === 'rejected' ? '修改' : '编辑'}
                        </button>
                        {recipe.status === 'draft' && (
                          <button
                            onClick={() => handleSubmit(recipe.id)}
                            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.statusSuccess} ${uiSurfaces.focusRing}`}
                          >
                            <Send size={12} /> 提交审核
                          </button>
                        )}
                        {recipe.status === 'rejected' && (
                          <button
                            onClick={() => handleEdit(recipe)}
                            className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                          >
                            <Send size={12} /> 修改并重提
                          </button>
                        )}
                      </>
                    )}
                    {recipe.status === 'approved' && (
                      <a
                        href={`/protocols/buffers/user/${recipe.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ExternalLink size={12} /> 查看公开页
                      </a>
                    )}
                    <button
                      onClick={() => handleDelete(recipe.id)}
                      className={`flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] dark:hover:text-red-200 hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}
                    >
                      <Trash2 size={12} /> 删除
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
