'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  CATALOG_STATUS_LABEL,
  catalogFromScan,
  createCatalog,
  listCatalog,
  listViolations,
  type CatalogExtension,
  type CatalogStatus,
  type ViolationExtension,
} from '@/lib/api/ide-utilities';
import { cn } from '@/lib/utils';

type Tab = 'catalog' | 'violations';
type StatusFilter = 'all' | CatalogStatus;

function formatDate(value: string | null) {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleDateString('vi-VN');
  } catch {
    return value;
  }
}

function formatDateTime(value: string) {
  try {
    return new Date(value).toLocaleString('vi-VN');
  } catch {
    return value;
  }
}

function statusBadgeVariant(status: CatalogStatus): 'success' | 'warning' | 'default' {
  switch (status) {
    case 'wildcard_approved':
    case 'fully_approved':
      return 'success';
    case 'has_pending':
      return 'warning';
    default:
      return 'default';
  }
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function IdeUtilitiesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const basePath = pathname.startsWith('/teacher') ? '/teacher/ide-utilities' : '/admin/ide-utilities';

  const [tab, setTab] = useState<Tab>('catalog');
  const [catalog, setCatalog] = useState<CatalogExtension[]>([]);
  const [violations, setViolations] = useState<ViolationExtension[]>([]);
  const [expandedExt, setExpandedExt] = useState<string | null>(null);
  const [openVersionKey, setOpenVersionKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importingKey, setImportingKey] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newIdentifier, setNewIdentifier] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPublisher, setNewPublisher] = useState('');

  const [catalogSearch, setCatalogSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [violationSearch, setViolationSearch] = useState('');

  const reloadCatalog = useCallback(async () => {
    setCatalog(await listCatalog());
  }, []);

  const reloadViolations = useCallback(async () => {
    setViolations(await listViolations());
  }, []);

  useEffect(() => {
    void Promise.all([reloadCatalog(), reloadViolations()]).catch((e: Error) => setError(e.message));
  }, [reloadCatalog, reloadViolations]);

  useEffect(() => {
    if (tab === 'violations') {
      void reloadViolations().catch((e: Error) => setError(e.message));
    }
  }, [tab, reloadViolations]);

  const kpi = useMemo(() => {
    const approved = catalog.filter(
      (c) => c.catalogStatus === 'wildcard_approved' || c.catalogStatus === 'fully_approved',
    ).length;
    const pending = catalog.filter((c) => c.catalogStatus === 'has_pending').length;
    const wildcard = catalog.filter((c) => c.catalogStatus === 'wildcard_approved').length;
    const full = catalog.filter((c) => c.catalogStatus === 'fully_approved').length;
    const totalIncidents = violations.reduce((sum, v) => sum + v.incidentCount, 0);
    const totalStudents = violations.reduce((sum, v) => sum + v.studentCount, 0);
    return { approved, pending, wildcard, full, totalIncidents, totalStudents };
  }, [catalog, violations]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter((ext) => {
      if (statusFilter !== 'all' && ext.catalogStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        ext.displayName.toLowerCase().includes(q) ||
        ext.publisher.toLowerCase().includes(q) ||
        ext.identifier.toLowerCase().includes(q)
      );
    });
  }, [catalog, catalogSearch, statusFilter]);

  const filteredViolations = useMemo(() => {
    const q = violationSearch.trim().toLowerCase();
    if (!q) return violations;
    return violations.filter(
      (v) =>
        (v.displayName ?? '').toLowerCase().includes(q) ||
        (v.publisher ?? '').toLowerCase().includes(q) ||
        v.extensionId.toLowerCase().includes(q),
    );
  }, [violations, violationSearch]);

  const onAddCatalog = async () => {
    if (!newIdentifier.trim() || !newDisplayName.trim() || !newPublisher.trim()) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await createCatalog({
        identifier: newIdentifier.trim(),
        displayName: newDisplayName.trim(),
        publisher: newPublisher.trim(),
      });
      setNewIdentifier('');
      setNewDisplayName('');
      setNewPublisher('');
      setShowAddForm(false);
      setInfo('Đã thêm tiện ích mới vào danh mục.');
      await reloadCatalog();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onImportFromViolation = async (item: {
    extensionId: string;
    version: string | null;
    displayName?: string | null;
  }) => {
    const key = `${item.extensionId}@${item.version ?? ''}`;
    setImportingKey(key);
    setError(null);
    setInfo(null);
    try {
      const res = await catalogFromScan({
        extensionId: item.extensionId,
        version: item.version ?? undefined,
        displayName: item.displayName ?? undefined,
      });
      if (res.alreadyExists) {
        setInfo(`${item.extensionId}${item.version ? `@${item.version}` : ''} đã có trong danh mục.`);
      } else if (res.createdExtension) {
        setInfo(`Đã thêm ${item.extensionId} vào danh mục.`);
      } else if (res.createdVersion) {
        setInfo(`Đã thêm phiên bản ${item.version} vào ${item.extensionId}.`);
      } else {
        setInfo('Đã cập nhật danh mục.');
      }
      await Promise.all([reloadCatalog(), reloadViolations()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImportingKey(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Quản lý tiện ích IDE"
        description="Danh mục tiện ích VS Code (duyệt theo phiên bản / *) và danh sách tiện ích vi phạm chưa được duyệt."
        actions={
          <Button type="button" onClick={() => setShowAddForm((v) => !v)}>
            {showAddForm ? (
              <>
                <X className="h-4 w-4" aria-hidden="true" />
                Đóng biểu mẫu
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Thêm tiện ích mới
              </>
            )}
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {info && (
        <Alert variant="success" role="status">
          <AlertDescription>{info}</AlertDescription>
        </Alert>
      )}

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Tổng tiện ích danh mục
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{catalog.length}</span>
          <span className="text-caption text-muted-foreground">Đang quản lý trong hệ thống</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-success bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Đã duyệt đầy đủ / *
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{kpi.approved}</span>
          <span className="text-caption text-muted-foreground">Hợp lệ khi sinh viên cài đặt</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-warning bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Có phiên bản chờ duyệt
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{kpi.pending}</span>
          <span className="text-caption text-muted-foreground">Cần kiểm tra phiên bản mới</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-danger bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Tiện ích vi phạm
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{violations.length}</span>
          <span className="text-caption tabular-nums text-muted-foreground">
            {kpi.totalIncidents} lượt phát hiện · {kpi.totalStudents} SV
          </span>
        </div>
      </div>

      {/* Collapsible Add Extension Form Card */}
      {showAddForm && (
        <section
          aria-label="Thêm tiện ích VS Code vào danh mục"
          className="flex flex-col gap-3 rounded-xl border border-border border-l-4 border-l-accent bg-surface p-4 shadow-sm"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="text-body font-semibold text-foreground">Thêm tiện ích VS Code vào danh mục</h2>
            <p className="text-caption text-muted-foreground">
              Nhập chính xác mã định danh dạng <code className="font-mono text-foreground">publisher.name</code> để hệ thống đối chiếu khi quét máy thi.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
            <label className="flex flex-col gap-1.5 text-caption font-semibold text-foreground">
              Tên tiện ích
              <Input
                placeholder="VD: C/C++"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-caption font-semibold text-foreground">
              Nhà phát hành
              <Input
                placeholder="VD: Microsoft"
                value={newPublisher}
                onChange={(e) => setNewPublisher(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-caption font-semibold text-foreground">
              Mã định danh (publisher.name)
              <Input
                className="font-mono"
                placeholder="ms-vscode.cpptools"
                value={newIdentifier}
                onChange={(e) => setNewIdentifier(e.target.value)}
              />
            </label>
            <Button
              type="button"
              loading={busy}
              disabled={busy || !newIdentifier.trim() || !newDisplayName.trim() || !newPublisher.trim()}
              onClick={() => void onAddCatalog()}
            >
              Thêm tiện ích
            </Button>
          </div>
        </section>
      )}

      {/* Pill Tab Switcher */}
      <div role="tablist" aria-label="Chế độ xem tiện ích IDE" className="flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'catalog'}
          onClick={() => setTab('catalog')}
          className={cn(
            'inline-flex h-9 items-center gap-2 rounded-full border px-4 text-small font-semibold transition-colors',
            tab === 'catalog'
              ? 'border-accent bg-accent-subtle text-accent-strong shadow-sm'
              : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground',
          )}
        >
          Danh mục tiện ích
          <span
            className={cn(
              'grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-caption font-semibold tabular-nums',
              tab === 'catalog' ? 'bg-accent-strong text-accent-foreground' : 'bg-surface-2 text-foreground',
            )}
          >
            {catalog.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'violations'}
          onClick={() => setTab('violations')}
          className={cn(
            'inline-flex h-9 items-center gap-2 rounded-full border px-4 text-small font-semibold transition-colors',
            tab === 'violations'
              ? 'border-accent bg-accent-subtle text-accent-strong shadow-sm'
              : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground',
          )}
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          Vi phạm
          <span
            className={cn(
              'grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-caption font-semibold tabular-nums',
              tab === 'violations'
                ? 'bg-accent-strong text-accent-foreground'
                : violations.length > 0
                  ? 'bg-danger-subtle text-danger-strong'
                  : 'bg-surface-2 text-foreground',
            )}
          >
            {violations.length}
          </span>
        </button>
      </div>

      {/* TAB 1: CATALOG */}
      {tab === 'catalog' && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                className="h-9 pl-9 text-small"
                placeholder="Tìm theo tên tiện ích, nhà phát hành, mã định danh..."
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo trạng thái duyệt">
              {(
                [
                  ['all', `Tất cả (${catalog.length})`],
                  ['wildcard_approved', `Duyệt * (${kpi.wildcard})`],
                  ['fully_approved', `Đã duyệt đủ (${kpi.full})`],
                  ['has_pending', `Chờ duyệt (${kpi.pending})`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-caption font-semibold tabular-nums transition-colors',
                    statusFilter === value
                      ? 'border-accent bg-accent-subtle text-accent-strong'
                      : 'border-border bg-surface-2 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center text-small text-muted-foreground shadow-sm">
              {catalog.length === 0
                ? 'Chưa có tiện ích nào trong danh mục.'
                : 'Không có tiện ích nào khớp với bộ lọc hiện tại.'}
            </div>
          ) : (
            <Table
              container={{ className: 'max-h-[65vh] rounded-xl border border-border bg-surface shadow-sm' }}
              className="w-full min-w-[920px] text-small"
            >
              <TableHeader className="sticky top-0 z-10 bg-surface-2">
                <TableRow className="text-left text-muted-foreground">
                  <TableHead className="px-4 py-2.5 font-semibold">Tên tiện ích</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Nhà phát hành</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Mã định danh</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Ngày xuất bản</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Phát hành gần nhất</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Trạng thái</TableHead>
                  <TableHead className="w-8 px-2 py-2.5" aria-label="Chi tiết" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCatalog.map((ext) => (
                  <TableRow
                    key={ext.id}
                    className="cursor-pointer transition-colors hover:bg-surface-2"
                    onClick={() => router.push(`${basePath}/${ext.id}`)}
                  >
                    <TableCell className="px-4 py-2.5 font-medium text-foreground">
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-accent/25 bg-accent-subtle text-caption font-bold text-accent-strong"
                        >
                          {initialsOf(ext.displayName)}
                        </span>
                        <span>{ext.displayName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-muted-foreground">{ext.publisher}</TableCell>
                    <TableCell className="px-4 py-2.5">
                      <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-foreground">
                        {ext.identifier}
                      </code>
                    </TableCell>
                    <TableCell className="px-4 py-2.5 tabular-nums text-muted-foreground">
                      {formatDate(ext.publishedAt)}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 tabular-nums text-muted-foreground">
                      {formatDate(ext.lastReleasedAt)}
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <Badge variant={statusBadgeVariant(ext.catalogStatus)}>
                        {CATALOG_STATUS_LABEL[ext.catalogStatus]}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-2 py-2.5 text-muted-foreground">
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {/* TAB 2: VIOLATIONS */}
      {tab === 'violations' && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                className="h-9 pl-9 text-small"
                placeholder="Tìm tiện ích vi phạm theo tên, nhà phát hành, mã..."
                value={violationSearch}
                onChange={(e) => setViolationSearch(e.target.value)}
              />
            </div>
            <span className="text-caption text-muted-foreground">
              Bấm vào một dòng để xem từng phiên bản và danh sách máy/sinh viên phát hiện.
            </span>
          </div>

          {filteredViolations.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center text-small text-muted-foreground shadow-sm">
              {violations.length === 0
                ? 'Chưa có tiện ích vi phạm chưa được duyệt.'
                : 'Không tìm thấy tiện ích vi phạm khớp từ khoá.'}
            </div>
          ) : (
            <Table
              container={{ className: 'rounded-xl border border-border bg-surface shadow-sm' }}
              className="w-full min-w-[920px] text-small"
            >
              <TableHeader className="sticky top-0 z-10 bg-surface-2">
                <TableRow className="text-left text-muted-foreground">
                  <TableHead className="px-4 py-2.5 font-semibold">Tên tiện ích</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Nhà phát hành</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Mã định danh</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Số phiên bản</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Số lần</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Số sinh viên</TableHead>
                  <TableHead className="px-4 py-2.5 font-semibold">Danh mục</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredViolations.map((ext) => {
                  const expanded = expandedExt === ext.extensionId;
                  return (
                    <ViolationExtensionRows
                      key={ext.extensionId}
                      ext={ext}
                      expanded={expanded}
                      openVersionKey={openVersionKey}
                      importingKey={importingKey}
                      onToggle={() => {
                        setExpandedExt(expanded ? null : ext.extensionId);
                        setOpenVersionKey(null);
                      }}
                      onToggleVersion={(key) => setOpenVersionKey((cur) => (cur === key ? null : key))}
                      onImport={(version, displayName) =>
                        void onImportFromViolation({
                          extensionId: ext.extensionId,
                          version,
                          displayName,
                        })
                      }
                      onOpenCatalog={() => {
                        if (ext.catalogExtensionPk) {
                          router.push(`${basePath}/${ext.catalogExtensionPk}`);
                        }
                      }}
                    />
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </div>
  );
}

function ViolationExtensionRows({
  ext,
  expanded,
  openVersionKey,
  importingKey,
  onToggle,
  onToggleVersion,
  onImport,
  onOpenCatalog,
}: {
  ext: ViolationExtension;
  expanded: boolean;
  openVersionKey: string | null;
  importingKey: string | null;
  onToggle: () => void;
  onToggleVersion: (key: string) => void;
  onImport: (version: string | null, displayName: string | null) => void;
  onOpenCatalog: () => void;
}) {
  return (
    <>
      <TableRow className="cursor-pointer transition-colors hover:bg-surface-2" onClick={onToggle}>
        <TableCell className="px-4 py-2.5 font-medium text-foreground">
          <div className="flex items-center gap-2">
            {expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span>{ext.displayName ?? '-'}</span>
          </div>
        </TableCell>
        <TableCell className="px-4 py-2.5 text-muted-foreground">{ext.publisher ?? '-'}</TableCell>
        <TableCell className="px-4 py-2.5">
          <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-foreground">
            {ext.extensionId}
          </code>
        </TableCell>
        <TableCell className="px-4 py-2.5 tabular-nums">{ext.versionCount}</TableCell>
        <TableCell className="px-4 py-2.5">
          <Badge variant="destructive" className="tabular-nums">
            {ext.incidentCount} lần
          </Badge>
        </TableCell>
        <TableCell className="px-4 py-2.5 tabular-nums">{ext.studentCount}</TableCell>
        <TableCell className="px-4 py-2.5">
          {ext.inCatalog ? (
            <button
              type="button"
              className="text-small font-semibold text-accent-strong hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCatalog();
              }}
            >
              Trong catalog
            </button>
          ) : (
            <Badge variant="default">Chưa có</Badge>
          )}
        </TableCell>
      </TableRow>
      {expanded && (
        <TableRow className="bg-surface-2 hover:bg-surface-2">
          <TableCell colSpan={7} className="p-4">
            <div className="flex flex-col gap-2.5">
              {ext.versions.map((ver) => {
                const vKey = `${ext.extensionId}@${ver.version ?? ''}`;
                const open = openVersionKey === vKey;
                const importKey = vKey;
                return (
                  <div
                    key={vKey}
                    className="overflow-hidden rounded-lg border border-border border-l-4 border-l-warning bg-surface shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-small"
                        onClick={() => onToggleVersion(vKey)}
                        aria-expanded={open}
                      >
                        {open ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <span className="font-mono font-semibold text-foreground">
                          {ver.version ?? '(không có version)'}
                        </span>
                        <Badge variant="warning" className="tabular-nums">
                          {ver.incidentCount} lần vi phạm
                        </Badge>
                      </button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={importingKey === importKey}
                        onClick={() => onImport(ver.version, ext.displayName)}
                      >
                        {importingKey === importKey ? 'Đang thêm…' : 'Thêm vào danh mục'}
                      </Button>
                    </div>
                    {open && (
                      <Table container={{ className: 'border-t border-border' }} className="w-full min-w-[720px] text-small">
                        <TableHeader className="bg-surface-2">
                          <TableRow className="text-left text-muted-foreground">
                            <TableHead className="px-3.5 py-2 font-semibold">Kỳ thi</TableHead>
                            <TableHead className="px-3.5 py-2 font-semibold">Môn</TableHead>
                            <TableHead className="px-3.5 py-2 font-semibold">MSSV</TableHead>
                            <TableHead className="px-3.5 py-2 font-semibold">Họ tên</TableHead>
                            <TableHead className="px-3.5 py-2 font-semibold">Máy</TableHead>
                            <TableHead className="px-3.5 py-2 font-semibold">Thời điểm</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {ver.incidents.map((inc) => (
                            <TableRow key={inc.scanItemId}>
                              <TableCell className="px-3.5 py-2">{inc.examSessionName ?? '-'}</TableCell>
                              <TableCell className="px-3.5 py-2 text-muted-foreground">{inc.courseName ?? '-'}</TableCell>
                              <TableCell className="px-3.5 py-2 font-mono text-caption">{inc.studentMssv}</TableCell>
                              <TableCell className="px-3.5 py-2 font-medium">{inc.studentFullName ?? '-'}</TableCell>
                              <TableCell className="px-3.5 py-2 font-mono text-caption text-muted-foreground">
                                {inc.machineName ?? inc.machineId}
                              </TableCell>
                              <TableCell className="px-3.5 py-2 text-caption tabular-nums text-muted-foreground">
                                {formatDateTime(inc.scannedAt)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </div>
                );
              })}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
