import React, { useCallback, useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Map as MapIcon,
  Table as TableIcon,
  List,
  Download,
  RefreshCw,
  X,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Upload,
  Building2,
  ThumbsUp,
  RotateCcw,
  Bell,
  Flag,
  AlertTriangle,
  Printer,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers3,
  SlidersHorizontal,
  Inbox,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import ReportVoiceEvidence from '../components/ReportVoiceEvidence';
import ReportMap from '../components/ReportMap';
import ReportCard from '../components/ReportCard';
import StatusBadge from '../components/StatusBadge';
import SkeletonList from '../components/SkeletonList';
import SearchField from '../components/SearchField';
import { getTicketAge } from '../utils/timeAgo';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  STATUSES,
  STATUS_LABELS,
  STATUS_COLORS,
  STATUS_BG,
} from '../utils/categories';

const PAGE_SIZE = 50;
const EMPTY_REPORTS = [];

function keepDialogFocus(event) {
  if (event.key !== 'Tab') return;
  const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), a[href], select:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')]
    .filter((control) => control.tabIndex >= 0 && control.getClientRects().length > 0);
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { t, locale, getCategoryLabel, getStatusLabel, getDepartmentLabel } = useLanguage();
  const { showToast, confirm } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const ticketParam = searchParams.get('ticket');
  const viewerId = user?.id || user?._id;
  const isWardOfficer = Boolean(user?.authorityId);
  const isNationalAdmin = user?.role === 'admin' && !user.authorityId && !user.jurisdictionId;
  const isAreaSupervisor = isNationalAdmin || user?.isAreaOfficial === true;
  const availableStatuses = isAreaSupervisor ? STATUSES : STATUSES.filter((status) => status !== 'submitted' && status !== 'rejected');
  const needsAttention = !isWardOfficer && searchParams.get('attention') === 'true';
  const reduced = useReducedMotion();

  const [reports, setReports] = useState([]);
  const [authorities, setAuthorities] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reporterContact, setReporterContact] = useState(null);
  const [contactPurpose, setContactPurpose] = useState('');
  const [loadingContact, setLoadingContact] = useState(false);
  const [cityQueues, setCityQueues] = useState([]);
  const [viewMode, setViewMode] = useState('list');
  const [mapFiltersOpen, setMapFiltersOpen] = useState(false);
  const mapMode = viewMode === 'map';

  // Pagination & server filters
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [matchingCount, setMatchingCount] = useState(null);
  const [loadedQueueKey, setLoadedQueueKey] = useState(null);

  // Filters
  const [filterStatus, setFilterStatus] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterAuthority, setFilterAuthority] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('');
  const [filterFlagged, setFilterFlagged] = useState(false);
  const [filterOverdue, setFilterOverdue] = useState(false);
  const [search, setSearch] = useState('');
  const [settledSearch, setSettledSearch] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const queueKey = JSON.stringify([page, filterStatus, filterCategory, filterAuthority, filterDepartment, filterFlagged, filterOverdue, needsAttention, settledSearch.trim(), sortBy]);

  // States
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);

  // Resolution / Management controls
  const [adminNote, setAdminNote] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [proofPreview, setProofPreview] = useState('');

  // Bulk Table Selection
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('in_progress');
  const [bulkUpdating, setBulkUpdating] = useState(false);

  // Real-time New Report Toast & Stable Database Summary Counts
  const [liveToast, setLiveToast] = useState(null);
  const [summaryCounts, setSummaryCounts] = useState(undefined);
  const fetchSeqRef = useRef(0);
  const queueRequest = useRef(null);
  const contextRequest = useRef(null);
  const realtimeReload = useRef(null);
  const currentQueueKey = useRef(queueKey);
  const filtersControl = useRef(null);
  const mapFiltersButton = useRef(null);
  const mapFiltersPanel = useRef(null);
  const mapFiltersHeading = useRef(null);
  const detailClose = useRef(null);
  const photoClose = useRef(null);
  const drawerOpen = Boolean(selected);

  useEffect(() => {
    if (!mapFiltersOpen) return;
    mapFiltersHeading.current?.focus();
    const dismissOutside = (event) => {
      if (mapFiltersPanel.current?.contains(event.target) || mapFiltersButton.current?.contains(event.target)) return;
      setMapFiltersOpen(false);
    };
    const dismissWithEscape = (event) => {
      if (event.key !== 'Escape' || event.target.tagName === 'SELECT') return;
      setMapFiltersOpen(false);
      mapFiltersButton.current?.focus();
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissWithEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissWithEscape);
    };
  }, [mapFiltersOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.activeElement;
    detailClose.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [drawerOpen]);

  useEffect(() => {
    if (!previewPhoto) return;
    const previous = document.activeElement;
    photoClose.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [previewPhoto]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() === settledSearch) return;
      setSettledSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, settledSearch]);
  useEffect(() => () => clearTimeout(realtimeReload.current), []);
  useEffect(() => () => { if (proofPreview) URL.revokeObjectURL(proofPreview); }, [proofPreview]);

  const canChooseCity = Boolean(isAreaSupervisor && selected);
  useEffect(() => {
    if (!canChooseCity) return;
    const controller = new AbortController();
    client.get('/jurisdictions', { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const areas = new Map(data.areas.map((area) => [area._id, area]));
      setCityQueues(data.areas.filter(({ type }) => type === 'municipality').map((city) => ({
        id: city._id,
        label: [city.name, ...[...(city.ancestorIds || [])].reverse().map((id) => areas.get(id)?.name)].filter(Boolean).join(', '),
      })));
    }).catch(() => {});
    return () => controller.abort();
  }, [canChooseCity]);

  const fetchQueueContext = useCallback(() => {
    contextRequest.current?.abort();
    const controller = new AbortController();
    contextRequest.current = controller;
    const options = { signal: controller.signal };
    client.get('/authorities', options).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (Array.isArray(data?.authorities)) setAuthorities(data.authorities);
      if (Array.isArray(data?.departments)) setDepartments(data.departments);
    }).catch(() => {});
    client.get('/reports/analytics', options).then(({ data }) => {
      if (!controller.signal.aborted) setSummaryCounts(data?.analytics ?? null);
    }).catch(() => {
      if (!controller.signal.aborted) setSummaryCounts(null);
    });
  }, []);

  useEffect(() => {
    fetchQueueContext();
    return () => contextRequest.current?.abort();
  }, [fetchQueueContext]);

  const fetchReports = async (isManual = false, targetPage = page, refreshContext = true) => {
    const seq = ++fetchSeqRef.current;
    queueRequest.current?.abort();
    const controller = new AbortController();
    queueRequest.current = controller;
    if (refreshContext) fetchQueueContext();
    if (isManual) setRefreshing(true);
    setLoadError('');
    try {
      const params = { page: targetPage, limit: PAGE_SIZE };
      if (filterStatus) params.status = filterStatus;
      if (filterCategory) params.category = filterCategory;
      if (!isWardOfficer && filterAuthority) params.authorityId = filterAuthority;
      if (!isWardOfficer && filterDepartment) params.department = filterDepartment;
      if (filterFlagged) params.flagged = 'true';
      if (filterOverdue) params.overdue = 'true';
      if (needsAttention) params.attention = 'true';
      if (settledSearch.trim()) params.q = settledSearch.trim();
      params.sort = sortBy;

      const reportsRes = await client.get('/reports', { params, signal: controller.signal });
      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;

      const nextReports = reportsRes.data?.reports;
      if (needsAttention && reportsRes.data?.attention !== true) throw new Error(t('staff.attentionUnavailable'));
      if (!Array.isArray(nextReports)) throw new Error('Missing report queue');
      const visibleIds = new Set(nextReports.map((report) => report._id));
      setReports(nextReports);
      setLoadedQueueKey(queueKey);
      setSelectedIds((ids) => ids.filter((id) => visibleIds.has(id)));
      setMatchingCount(reportsRes.data.totalCount ?? null);
      setTotalPages(reportsRes.data.totalPages ?? 1);
      if (targetPage > (reportsRes.data.totalPages ?? 1)) setPage(reportsRes.data.totalPages ?? 1);

      setSelected((current) => current ? nextReports.find((row) => row._id === current._id) || current : current);
    } catch (err) {
      if (!controller.signal.aborted && seq === fetchSeqRef.current) {
        setMatchingCount(null);
        setLoadError(needsAttention ? t('staff.attentionUnavailable') : err.response?.data?.message || 'Unable to load the report queue.');
      }
    } finally {
      if (!controller.signal.aborted && seq === fetchSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    clearTimeout(realtimeReload.current);
    currentQueueKey.current = queueKey;
    setSelectedIds([]);
    setLoading(true);
    void fetchReports(false, page, false);
    return () => queueRequest.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueKey]);

  useEffect(() => {
    setReporterContact(null);
    setContactPurpose('');
    if (!ticketParam) { setSelected(null); return; }
    const controller = new AbortController();
    setSelected((current) => current?._id === ticketParam ? current : null);
    client.get(`/reports/${encodeURIComponent(ticketParam)}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted || !data.report) return;
        setSelected(data.report);
        if (data.canViewReporterContact === true) setReporterContact({ ticketId: ticketParam, viewerId });
      })
      .catch((error) => {
        if (!controller.signal.aborted) showToast(error.response?.data?.message || 'Couldn’t open the report details.', 'error');
      });
    return () => controller.abort();
  }, [ticketParam, viewerId, showToast]);

  const revealContact = async () => {
    const request = reporterContact;
    setLoadingContact(true);
    try {
      const { data } = await client.post(`/reports/${encodeURIComponent(request.ticketId)}/reporter-contact`, { purpose: contactPurpose });
      setReporterContact((current) => current === request ? { ...current, revealed: true, details: data.reporter } : current);
    } catch (error) {
      showToast(error.response?.data?.message || t('staff.reporterUnavailable'), 'error');
    } finally {
      setLoadingContact(false);
    }
  };

  useEffect(() => {
    setAdminNote('');
    setProofFile(null);
    setProofPreview('');
  }, [selected?._id]);

  const selectTicket = (ticket) => {
    setSelected(ticket);
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      if (ticket?._id) params.set('ticket', ticket._id);
      else params.delete('ticket');
      return params;
    }, { replace: true });
  };

  const refreshFromEvent = () => {
    clearTimeout(realtimeReload.current);
    realtimeReload.current = setTimeout(() => { void fetchReports(); }, 220);
  };
  useSocket(
    (r) => {
      refreshFromEvent();
      setLiveToast(r);
      setTimeout(() => {
        setLiveToast((curr) => (curr?._id === r._id ? null : curr));
      }, 7000);
    },
    (u) => {
      refreshFromEvent();
      setSelected((prev) => (prev?._id === u._id ? { ...prev, status: u.status, upvoteCount: u.upvoteCount } : prev));
    },
    ({ id }) => {
      refreshFromEvent();
      setSelected((prev) => (prev?._id === id ? null : prev));
      if (ticketParam === id) setSearchParams({}, { replace: true });
    },
    undefined,
    undefined,
    undefined,
    ({ _id, upvoteCount }) => {
      refreshFromEvent();
      setSelected((prev) => (prev?._id === _id ? { ...prev, upvoteCount } : prev));
    }
  );

  const filtered = reports;
  const selectionMatchesQueue = loadedQueueKey === queueKey && search.trim() === settledSearch.trim() && !loadError;
  const canChangeSelection = selectionMatchesQueue && !bulkUpdating;
  const allTicketsSelected = filtered.length > 0 && filtered.every((report) => selectedIds.includes(report._id));

  const statusCounts = summaryCounts?.byStatus;
  const stats = {
    total: summaryCounts?.totalReports ?? '—',
    submitted: statusCounts ? statusCounts.submitted ?? 0 : '—',
    assigned: statusCounts ? statusCounts.assigned ?? 0 : '—',
    progress: statusCounts ? statusCounts.in_progress ?? 0 : '—',
    resolved: statusCounts ? statusCounts.resolved ?? 0 : '—',
    flagged: summaryCounts?.flaggedCount ?? '—',
    overdue: summaryCounts?.overdueCount ?? '—',
  };

  const handleQuickInlineStatus = async (reportId, newStatus) => {
    try {
      const res = await client.patch(`/reports/${reportId}/status`, {
        status: newStatus,
        note: `Quick status update to ${STATUS_LABELS[newStatus] || newStatus} by ${user.name}`,
      });
      setReports((prev) =>
        prev.map((r) => (r._id === res.data.report._id ? res.data.report : r))
      );
      setSelected((prev) => (prev?._id === res.data.report._id ? res.data.report : prev));
      showToast(`Ticket marked ${STATUS_LABELS[newStatus]}.`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Status update failed', 'error');
    }
  };

  const updateStatus = async (newStatus) => {
    if (!selected) return;
    if (adminNote.trim().length < 5) {
        showToast(
          'Enter an officer note of at least five characters before updating the status.',
          'error'
        );
        return;
    }
    if (newStatus === 'resolved' && !proofFile) {
        showToast(
          'Add a photo of the finished repair before marking the report resolved.',
          'error'
        );
        return;
    }
    setUpdating(true);
    try {
      const noteText =
        adminNote.trim() || `Updated to ${STATUS_LABELS[newStatus] || newStatus} by ${user.name}`;
      let res;
      if (proofFile) {
        const formData = new FormData();
        formData.append('status', newStatus);
        formData.append('note', noteText);
        formData.append('photo', proofFile);
        res = await client.patch(`/reports/${selected._id}/status`, formData);
      } else {
        res = await client.patch(`/reports/${selected._id}/status`, {
          status: newStatus,
          note: noteText,
        });
      }
      setReports((prev) =>
        prev.map((r) => (r._id === res.data.report._id ? res.data.report : r))
      );
      setSelected(res.data.report);
      setAdminNote('');
      setProofFile(null);
      setProofPreview('');
      showToast(`Ticket updated to ${STATUS_LABELS[newStatus]}.`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Update failed', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleManageReport = async (patchPayload) => {
    if (!selected) return;
    setUpdating(true);
    try {
      const res = await client.patch(`/reports/${selected._id}/manage`, patchPayload);
      setReports((prev) =>
        prev.map((r) => (r._id === res.data.report._id ? res.data.report : r))
      );
      setSelected(res.data.report);
      showToast('Ticket assignment/priority saved.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update assignment or priority', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleBulkStatusUpdate = async () => {
    if (!canChangeSelection || selectedIds.length === 0) return;
    setBulkUpdating(true);
    try {
      const results = await Promise.allSettled(
        selectedIds.map((id) =>
          client.patch(`/reports/${id}/status`, {
            status: bulkStatus,
            note: `Bulk updated to ${STATUS_LABELS[bulkStatus] || bulkStatus} by ${user.name}`,
          })
        )
      );
      const failed = selectedIds.filter((_, index) => results[index].status === 'rejected');
      const updated = selectedIds.length - failed.length;
      showToast(failed.length ? `${updated} updated. ${failed.length} failed.` : `Updated ${updated} tickets to ${STATUS_LABELS[bulkStatus]}.`, failed.length ? 'error' : 'success');
      setSelectedIds((ids) => ids.filter((id) => failed.includes(id)));
      if (currentQueueKey.current === queueKey) await fetchReports();
    } catch (err) {
      showToast(err.response?.data?.message || 'Bulk update failed.', 'error');
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: 'Delete this report?',
      message: 'This permanently deletes the report and its photos.',
      confirmLabel: 'Delete Permanently',
      danger: true,
    });
    if (!ok) return;

    try {
      await client.delete(`/reports/${selected._id}`);
      setReports((prev) => prev.filter((r) => r._id !== selected._id));
      selectTicket(null);
      showToast('Report deleted.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Delete failed', 'error');
    }
  };

  const handleClearFlags = async () => {
    if (!selected) return;
    setUpdating(true);
    try {
      const res = await client.delete(`/reports/${selected._id}/flags`);
      setReports((prev) =>
        prev.map((r) => (r._id === res.data.report._id ? res.data.report : r))
      );
      setSelected(res.data.report);
      showToast('Community flags cleared.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to clear flags', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleProofChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofFile(file);
    setProofPreview(URL.createObjectURL(file));
  };

  const copyText = async (txt, setFlag) => {
    try {
      await navigator.clipboard.writeText(txt);
      setFlag(true);
      setTimeout(() => setFlag(false), 1800);
    } catch {
      showToast('Clipboard is unavailable. Select and copy the text manually.', 'error');
    }
  };

  const exportCsv = () => {
    const headers = [
      'Ticket ID',
      'Category',
      'Priority',
      'Status',
      'Upvotes',
      'Flags',
      'Created At',
    ];
    const escapeCell = (val) => {
      const value = String(val ?? '');
      const safe = typeof val === 'string' && (/^\s*[=+@-]|^[\t\r\n]/.test(value)) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = filtered.map((r) => [
      r._id,
      CATEGORY_LABEL[r.category] || r.category,
      r.priority || 'medium',
      STATUS_LABELS[r.status] || r.status,
      r.upvoteCount ?? r.upvotes?.length ?? 0,
      r.flags?.length || 0,
      new Date(r.createdAt).toISOString(),
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fixmycity-grievances-p${page}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${rows.length} rows to CSV.`, 'success');
  };

  const clearSearch = () => {
    setSearch('');
    setSettledSearch('');
  };

  const setAttention = (enabled) => {
    if (needsAttention === enabled) return;
    const next = new URLSearchParams(searchParams);
    if (enabled) next.set('attention', 'true');
    else next.delete('attention');
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const activeFilters = [
    filterStatus && { key: 'status', label: getStatusLabel(filterStatus), clear: () => setFilterStatus('') },
    filterCategory && { key: 'category', label: getCategoryLabel(filterCategory), clear: () => setFilterCategory('') },
    !isWardOfficer && filterDepartment && { key: 'department', label: getDepartmentLabel(filterDepartment), clear: () => setFilterDepartment('') },
    !isWardOfficer && filterAuthority && {
      key: 'ward',
      label: filterAuthority === 'unassigned' ? 'Unassigned Only' : authorities.find((ward) => ward._id === filterAuthority)?.name || 'Selected ward',
      clear: () => setFilterAuthority(''),
    },
    filterFlagged && { key: 'flagged', label: 'Flagged', clear: () => setFilterFlagged(false) },
    filterOverdue && { key: 'overdue', label: 'Overdue', clear: () => setFilterOverdue(false) },
    needsAttention && { key: 'attention', label: t('staff.needsAttention'), clear: () => setAttention(false) },
    search.trim() && { key: 'search', label: search.trim(), clear: clearSearch },
  ].filter(Boolean);

  const resetAllFilters = () => {
    setFilterStatus('');
    setFilterCategory('');
    setFilterAuthority('');
    setFilterDepartment('');
    setFilterFlagged(false);
    setFilterOverdue(false);
    setAttention(false);
    clearSearch();
    setPage(1);
  };

  const changeView = (mode) => {
    if (viewMode === mode) return;
    if (filtersControl.current) filtersControl.current.open = false;
    setMapFiltersOpen(false);
    setViewMode(mode);
  };

  const closeMapFilters = () => {
    setMapFiltersOpen(false);
    mapFiltersButton.current?.focus();
  };

  const toggleSelectAll = () => {
    setSelectedIds(allTicketsSelected ? [] : filtered.map((report) => report._id));
  };

  const toggleRowId = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selCoords = selected?.location?.coordinates;
  const selHasCoords = Array.isArray(selCoords) && selCoords.length === 2;
  const selLng = selHasCoords ? selCoords[0] : null;
  const selLat = selHasCoords ? selCoords[1] : null;
  const ownTeam = authorities.find(({ _id }) => _id === user?.authorityId?._id) || user?.authorityId;
  const ownWard = ownTeam?.wardName || ownTeam?.name;
  const departmentName = ownTeam?.department && getDepartmentLabel(ownTeam.department);
  const officerScope = [ownWard || t('staff.ward'), departmentName].filter(Boolean).join(' · ');
  const matchLabel = matchingCount === null ? '' : t(matchingCount === 1 ? 'staff.matchOne' : 'staff.matchMany', { count: matchingCount.toLocaleString(locale) });

  return (
    <div className="civic-queue atlas-operations flex h-full flex-col" data-view={viewMode}>
      <div className="atlas-ops-chrome relative z-30 shrink-0">
      <header className="admin-queue-heading flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="atlas-ops-title">
          <h1 className="civic-page-heading">{t(mapMode ? 'staff.reportMapRegion' : 'nav.operations')}</h1>
          {!mapMode && isWardOfficer && <span className="admin-queue-scope mt-1"><Layers3 size={14} aria-hidden="true" />{officerScope}</span>}
          {!mapMode && !loading && summaryCounts === null && <p role="status" className="atlas-muted mt-1 text-sm">{t('staff.totalsError')}</p>}
        </div>
        <div className="atlas-ops-view-controls">
          <div role="group" aria-label={t('staff.operationViews')} className="atlas-segmented atlas-desk-views">
          {[
            { mode: 'list', label: 'staff.listOnly', Icon: List },
            { mode: 'table', label: 'staff.table', Icon: TableIcon },
            { mode: 'map', label: 'staff.reportMap', Icon: MapIcon },
          ].map(({ mode, label, Icon }) => (
            <button key={mode} type="button" onClick={() => changeView(mode)} aria-pressed={viewMode === mode}
              className="inline-flex items-center justify-center gap-1.5">
              <Icon size={15} aria-hidden="true" />{t(label)}
            </button>
          ))}
          </div>
          {mapMode && <button ref={mapFiltersButton} type="button" aria-expanded={mapFiltersOpen} aria-controls="report-map-filters"
            aria-label={t('staff.mapFilters')} className="civic-button civic-button--secondary atlas-map-filter-button"
            onClick={() => mapFiltersOpen ? closeMapFilters() : setMapFiltersOpen(true)}>
            <SlidersHorizontal size={15} aria-hidden="true" />{t('staff.mapFilters')}
            {activeFilters.length > 0 && <span aria-hidden="true" className="atlas-map-filter-count">{activeFilters.length.toLocaleString(locale)}</span>}
          </button>}
        </div>
      </header>
      <div ref={mapFiltersPanel} id={mapMode ? 'report-map-filters' : undefined} hidden={mapMode && !mapFiltersOpen}
        role={mapMode ? 'region' : undefined} aria-labelledby={mapMode ? 'report-map-filters-heading' : undefined}
        className={mapMode ? 'atlas-map-filter-panel' : undefined}>
      {mapMode && <div className="atlas-map-filter-heading">
        <h2 ref={mapFiltersHeading} tabIndex={-1} id="report-map-filters-heading" className="font-bold">{t('staff.mapFilters')}</h2>
        <button type="button" className="civic-icon-button" aria-label={t('common.close')} onClick={closeMapFilters}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>}
      <div className="atlas-desk-band shrink-0 border-b">
        <div role="group" aria-label={t('staff.statusFilters')} className="atlas-status-grid">
          <FilterChip
            active={!filterStatus && !filterFlagged && !filterOverdue && !needsAttention}
            label={t('staff.allTickets')}
            count={stats.total}
            onClick={() => {
              setFilterStatus('');
              setFilterFlagged(false);
              setFilterOverdue(false);
              setAttention(false);
              setPage(1);
            }}
          />
          <FilterChip
            active={filterStatus === 'submitted'}
            tone="submitted"
            label={t('status.submitted')}
            count={stats.submitted}
            onClick={() => {
              setFilterFlagged(false);
              setFilterOverdue(false);
              setFilterStatus(filterStatus === 'submitted' ? '' : 'submitted');
              setPage(1);
            }}
          />
          <FilterChip
            active={filterStatus === 'assigned'}
            tone="assigned"
            label={t('status.assigned')}
            count={stats.assigned}
            onClick={() => {
              setFilterFlagged(false);
              setFilterOverdue(false);
              setFilterStatus(filterStatus === 'assigned' ? '' : 'assigned');
              setPage(1);
            }}
          />
          <FilterChip
            active={filterStatus === 'in_progress'}
            tone="progress"
            label={t('status.in_progress')}
            count={stats.progress}
            onClick={() => {
              setFilterFlagged(false);
              setFilterOverdue(false);
              setFilterStatus(filterStatus === 'in_progress' ? '' : 'in_progress');
              setPage(1);
            }}
          />
          <FilterChip
            active={filterStatus === 'resolved'}
            tone="resolved"
            label={t('status.resolved')}
            count={stats.resolved}
            onClick={() => {
              setFilterFlagged(false);
              setFilterOverdue(false);
              setFilterStatus(filterStatus === 'resolved' ? '' : 'resolved');
              setPage(1);
            }}
          />
        </div>
        <div className="atlas-desk-controls">
        <div className="flex flex-wrap gap-1">
          {!isWardOfficer && <button type="button" aria-pressed={needsAttention}
            className="atlas-attention-toggle inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold"
            onClick={() => { resetAllFilters(); if (!needsAttention) setAttention(true); }}>
            <AlertTriangle size={14} aria-hidden="true" /> {t('staff.needsAttention')}
          </button>}
          <button
            type="button"
            aria-pressed={filterFlagged}
            onClick={() => {
              setFilterFlagged((v) => {
                const next = !v;
                if (next) {
                  setFilterStatus('');
                  setFilterOverdue(false);
                }
                return next;
              });
              setPage(1);
            }}
            className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              filterFlagged
                ? 'bg-rose-50 text-rose-800'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Flag className="w-3 h-3" />
            <span>{t('staff.flagged', { count: stats.flagged })}</span>
          </button>
          <button
            type="button"
            aria-pressed={filterOverdue}
            onClick={() => {
              setFilterOverdue((v) => {
                const next = !v;
                if (next) {
                  setFilterStatus('');
                  setFilterFlagged(false);
                }
                return next;
              });
              setPage(1);
            }}
            className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              filterOverdue
                ? 'bg-amber-50 text-amber-900'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            <span>{t('staff.overdue', { count: stats.overdue })}</span>
          </button>
        </div>
        </div>
      </div>

      {needsAttention && <p className="shrink-0 border-b border-amber-100 bg-amber-50 px-3 py-2 text-sm text-amber-950 sm:px-5">{t('staff.attentionHint')}</p>}
      <div className="civic-queue-filters relative z-20 flex shrink-0 flex-wrap items-center gap-2">
        <div className="w-full min-w-0 lg:w-auto lg:min-w-[235px] lg:max-w-lg lg:flex-1">
          <SearchField label={t('staff.search')} placeholder={t('staff.searchHint')} value={search} onChange={setSearch}
            onSubmit={() => { setSettledSearch(search.trim()); setPage(1); }} />
        </div>

        <details ref={filtersControl} className="atlas-queue-options group max-w-full" onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open && event.target.tagName !== 'SELECT') {
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary className="civic-button civic-button--secondary cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal size={15} aria-hidden="true" />
            {t('staff.moreFilters')}
            <ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" />
          </summary>
          <div className="atlas-queue-options-panel mt-2 grid gap-2 rounded-xl border border-slate-200 bg-white p-3">
            {!isWardOfficer && departments.length > 0 && <label className="atlas-filter-field">
              <span>{t('staff.byDepartment')}</span>
              <select aria-label={t('staff.byDepartment')} value={filterDepartment}
                onChange={(event) => {
                  const next = event.target.value;
                  setFilterDepartment(next);
                  if (next && filterAuthority && authorities.find(({ _id }) => _id === filterAuthority)?.department !== next) setFilterAuthority('');
                  setPage(1);
                }}>
                <option value="">{t('staff.allDepartments')}</option>
                {departments.map((department) => <option key={department} value={department}>{getDepartmentLabel(department)}</option>)}
              </select>
            </label>}
            <select aria-label={t('staff.byCategory')} value={filterCategory}
              onChange={(event) => { setFilterCategory(event.target.value); setPage(1); }}
              className="w-full rounded-lg border bg-white px-2 py-2 text-sm">
              <option value="">{t('feed.allCategories')}</option>
              {CATEGORIES.filter(({ id }) => !user.reportCategories || user.reportCategories.includes(id))
                .map(({ id }) => <option key={id} value={id}>{getCategoryLabel(id)}</option>)}
            </select>
            {!isWardOfficer && (
              <select aria-label={t('staff.byWard')} value={filterAuthority}
                onChange={(event) => { setFilterAuthority(event.target.value); setPage(1); }}
                className="w-full rounded-lg border bg-white px-2 py-2 text-sm">
                <option value="">{t('staff.allWards')}</option>
                {!filterDepartment && <option value="unassigned">{t('staff.unassignedOnly')}</option>}
                {authorities.filter(({ department }) => !filterDepartment || department === filterDepartment)
                  .map(({ _id, name, department, wardName }) => <option key={_id} value={_id}>{wardName || name} · {getDepartmentLabel(department)}</option>)}
              </select>
            )}
            <select aria-label={t('staff.sort')} value={sortBy}
              onChange={(event) => { setSortBy(event.target.value); setPage(1); }}
              className="w-full rounded-lg border bg-white px-2 py-2 text-sm">
              <option value="newest">{t('staff.newest')}</option>
              <option value="priority">{t('staff.prioritySort')}</option>
              <option value="upvotes">{t('staff.votesSort')}</option>
              <option value="oldest">{t('staff.oldest')}</option>
            </select>
            <button className="civic-button civic-button--secondary justify-self-start" type="button" onClick={() => {
              filtersControl.current.open = false;
              filtersControl.current.querySelector('summary')?.focus();
            }}>{t('common.done')}</button>
          </div>
        </details>

        {loadError && <p role="alert" className="w-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{loadError} <button type="button" onClick={() => fetchReports(true)} className="font-bold underline">{t('myReports.retry')}</button></p>}
        {search.trim() && !loadError && <p role="status" className="w-full text-sm text-slate-600 lg:w-auto">
          {loading || search.trim() !== settledSearch || loadedQueueKey !== queueKey
            ? t('staff.searching')
            : matchLabel}
        </p>}
        <div className="atlas-queue-actions ml-auto flex min-w-0 flex-wrap items-center gap-2">
          {totalPages > 1 && <div className="atlas-pagination inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-bold text-slate-600 tabular-nums">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="atlas-page-action hover:text-[#0B1F3A] disabled:opacity-35 cursor-pointer"
              title={t('staff.previous')}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1">
              {t('staff.page', { page, total: totalPages })}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="atlas-page-action hover:text-[#0B1F3A] disabled:opacity-35 cursor-pointer"
              title={t('staff.next')}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>}

          {!loadError && <button
            type="button"
            onClick={() => fetchReports(true, page)}
            title={t('staff.sync')}
            aria-label={t('staff.sync')}
            disabled={refreshing}
            className="civic-button civic-button--secondary !px-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>}
          <button
            type="button"
            onClick={exportCsv}
            disabled={!selectionMatchesQueue || filtered.length === 0}
            className="civic-button civic-button--secondary atlas-export-button"
            aria-label={t('staff.export')}
            title={t('staff.export')}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('staff.export')}</span>
          </button>
        </div>
      </div>

      {activeFilters.length > 0 && (
        <div role="group" aria-label={t('staff.activeFilters')} className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-3 pb-2 sm:px-5">
          {activeFilters.map(({ key, label, clear }) => (
            <button
              key={key}
              type="button"
              aria-label={t('staff.removeFilter', { label })}
              title={label}
              onClick={() => { clear(); setPage(1); }}
              className="inline-flex min-h-9 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:border-emerald-500 hover:bg-emerald-100"
            >
              <span className="max-w-56 truncate">{label}</span>
              <X size={13} className="shrink-0" aria-hidden="true" />
            </button>
          ))}
          <button type="button" onClick={resetAllFilters} className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            <RotateCcw size={13} aria-hidden="true" /> {t('staff.clearFilters')}
          </button>
        </div>
      )}
      </div>
      </div>

      {/* Live Socket Notification Banner */}
      {liveToast && (
        <div className="bg-[#0B1F3A] text-white px-5 py-2 flex items-center justify-between text-xs shrink-0 border-b border-amber-400">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-bold text-amber-300 uppercase tracking-wider shrink-0">
              New Incoming Ticket:
            </span>
            <span className="truncate font-medium">
              [{getCategoryLabel(liveToast.category)}] {liveToast.description}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                selectTicket(liveToast);
                setLiveToast(null);
              }}
              className="bg-amber-400 text-[#0B1F3A] px-2.5 py-0.5 rounded font-extrabold text-[11px] cursor-pointer"
            >
              Open Ticket
            </button>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="civic-queue-work flex-1 flex min-h-0 relative overflow-hidden">
        {viewMode === 'list' && (
          <section aria-labelledby="report-queue-heading" className="atlas-ops-pane atlas-ops-list w-full overflow-y-auto p-3">
            <div className="atlas-ops-list-heading">
              <h2 id="report-queue-heading" className="text-sm font-bold">{t('staff.queue')}</h2>
              {!loading && selectionMatchesQueue && !search.trim() && matchLabel && <span className="atlas-muted text-xs tabular-nums">{matchLabel}</span>}
            </div>
            {loading ? (
              <SkeletonList count={6} heightClass="h-24" />
            ) : filtered.length === 0 ? (
              <div className="atlas-ops-empty">
                <span className="atlas-tile-icon"><Inbox size={22} aria-hidden="true" /></span>
                <p className="text-sm font-bold text-slate-700">{t('staff.empty')}</p>
                {activeFilters.length > 0 && <button type="button" onClick={resetAllFilters} className="text-sm font-semibold text-emerald-800 underline">{t('staff.clearQueueFilters')}</button>}
              </div>
            ) : (
              <div className="atlas-ops-grid">
                {filtered.map((r) => (
                  <ReportCard
                    key={r._id}
                    report={r}
                    active={selected?._id === r._id}
                    onClick={() => selectTicket(r)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {mapMode && (
          <section aria-label={t('staff.reportMapRegion')} className="atlas-ops-pane flex min-w-0 flex-1 overflow-hidden">
            <ReportMap
              reports={selectionMatchesQueue ? filtered : EMPTY_REPORTS}
              queueKey={selectionMatchesQueue ? queueKey : null}
              loading={loading || (!loadError && !selectionMatchesQueue)}
              authorities={authorities}
              selected={selected}
              onSelect={selectTicket}
            />
          </section>
        )}

        {viewMode === 'table' && (
          <main className="atlas-ops-pane flex-1 flex flex-col min-w-0 bg-white overflow-hidden">
            {selectionMatchesQueue && selectedIds.length > 0 && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-[#0B1F3A] px-3 py-2.5 text-white sm:px-5">
                <span role="status" className="text-xs font-bold">
                  {selectedIds.length} selected on this page
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Bulk ticket status"
                    disabled={bulkUpdating}
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value)}
                    className="bg-white/10 border border-white/20 text-white rounded-lg px-2.5 py-1 text-xs font-bold"
                  >
                    {availableStatuses.map((s) => (
                      <option key={s} value={s} className="text-slate-900">
                        {getStatusLabel(s)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={bulkUpdating}
                    onClick={handleBulkStatusUpdate}
                    className="bg-amber-400 hover:bg-amber-300 text-[#0B1F3A] text-xs font-extrabold px-3 py-1.5 rounded-lg transition disabled:opacity-50 cursor-pointer"
                  >
                    {bulkUpdating ? 'Applying...' : 'Apply Status'}
                  </button>
                  <button
                    type="button"
                    disabled={bulkUpdating}
                    onClick={() => setSelectedIds([])}
                    className="text-xs text-slate-300 hover:text-white px-2 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                  <tr className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3 w-9">
                      <input
                        type="checkbox"
                        aria-label="Select all tickets on this page"
                        ref={(node) => { if (node) node.indeterminate = selectionMatchesQueue && selectedIds.length > 0 && !allTicketsSelected; }}
                        disabled={!canChangeSelection || filtered.length === 0}
                        checked={selectionMatchesQueue && allTicketsSelected}
                        onChange={toggleSelectAll}
                      />
                    </th>
                    <th className="py-3 px-3">{t('staff.issue')}</th>
                    <th className="py-3 px-3">{t('staff.ward')}</th>
                    <th className="py-3 px-3">{t('staff.citizenShort')}</th>
                    <th className="py-3 px-3">{t('staff.flags')}</th>
                    <th className="py-3 px-3">{t('staff.quickStatus')}</th>
                    <th className="py-3 px-3 text-right">{t('staff.age')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filtered.map((r) => {
                    const age = getTicketAge(r.createdAt, r.status, t);
                    const isSelectedRow = selected?._id === r._id;
                    return (
                      <tr
                        key={r._id}
                        onClick={() => selectTicket(r)}
                        className={`cursor-pointer transition ${
                          isSelectedRow ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ticket ${r.description || r._id}`}
                            disabled={!canChangeSelection}
                            checked={selectionMatchesQueue && selectedIds.includes(r._id)}
                            onChange={() => toggleRowId(r._id)}
                          />
                        </td>
                        <td className="py-2.5 px-3 max-w-xs">
                          <p className="font-bold text-[#0B1F3A] truncate">
                            {getCategoryLabel(r.category)}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{r.description}</p>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] font-semibold text-slate-700">
                          {r.authorityId?.name || r.municipalityId?.name || (
                            <span className="text-amber-700 font-bold">{t('staff.unassigned')}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <p className="font-semibold text-slate-800">
                            {t('staff.citizenShort')}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            ▲ {r.upvoteCount ?? r.upvotes?.length ?? 0} upvotes
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                                r.priority === 'high'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : r.priority === 'low'
                                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              {t(`staff.${r.priority || 'medium'}`)}
                            </span>
                            {r.flags?.length > 0 && (
                              <span
                                title="Flagged by citizens"
                                className="inline-flex items-center gap-0.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200"
                              >
                                <Flag className="w-2.5 h-2.5" />
                                {r.flags.length}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={r.status}
                            onChange={(e) => handleQuickInlineStatus(r._id, e.target.value)}
                            style={{
                              backgroundColor: STATUS_BG[r.status] || '#F1F5F9',
                              color: STATUS_COLORS[r.status] || '#0B1F3A',
                              borderColor: `${STATUS_COLORS[r.status] || '#CBD5E1'}55`,
                            }}
                            className="border rounded-lg px-2 py-1 text-[11px] font-extrabold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] cursor-pointer"
                          >
                            {STATUSES.map((s) => (
                              <option
                                key={s}
                                value={s}
                                style={{ color: '#0B1F3A', backgroundColor: '#FFFFFF' }}
                              >
                                {getStatusLabel(s)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                              age.tone === 'overdue'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : age.tone === 'warning'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {age.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </main>
        )}

        {/* Slide-Over Right Drawer Inspector */}
        {selected && (
          <>
            <div
              onClick={() => selectTicket(null)}
              className="fixed inset-0 bg-slate-950/25 z-[1190] print:hidden"
            />
            <motion.aside role="dialog" aria-modal="true" aria-label={t('staff.details')} initial={reduced ? false : { x: 80, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }} transition={{ duration: reduced ? 0 : 0.19 }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && event.target.tagName !== 'SELECT') { event.stopPropagation(); selectTicket(null); }
                else keepDialogFocus(event);
              }}
              className="ticket-dossier fixed top-0 right-0 bottom-0 w-full max-w-[480px] bg-white border-l border-slate-200 flex flex-col z-[1200] shadow-2xl">
              <div className="p-4 bg-[#0B1F3A] text-white flex justify-between items-start gap-3 shrink-0 border-b-2 border-amber-400">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[11px] font-extrabold text-amber-300 uppercase tracking-wider truncate">
                      {getCategoryLabel(selected.category)}
                    </span>
                    <StatusBadge status={selected.status} />
                  </div>
                  <h3 className="font-bold text-sm text-white leading-snug line-clamp-2">
                    {selected.description}
                  </h3>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => copyText(selected._id, setCopiedId)}
                      className="inline-flex items-center gap-1 text-[10px] font-mono bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded text-slate-200 cursor-pointer"
                    >
                      {copiedId ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                      <span>#{selected._id.slice(-8).toUpperCase()}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 text-[10px] font-bold bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded text-slate-200 cursor-pointer print:hidden"
                    >
                      <Printer className="w-3 h-3" />
                      <span>{t('staff.print')}</span>
                    </button>
                  </div>
                </div>
                <button
                  ref={detailClose}
                  type="button"
                  onClick={() => selectTicket(null)}
                  className="grid size-11 place-items-center rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition cursor-pointer shrink-0 print:hidden"
                  title={t('staff.closeReport')}
                  aria-label={t('staff.closeReport')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {selected.hasVoice && <ReportVoiceEvidence key={selected._id} reportId={selected._id} />}
                {selected.corroborations?.filter((item) => item.hasVoice).map((item) => (
                  <ReportVoiceEvidence key={item._id} reportId={selected._id} evidenceId={item._id} />
                ))}
                {Number.isFinite(selected.resolutionMinutes) && <p className="text-sm font-semibold text-emerald-800">
                  Resolved in {Math.floor(selected.resolutionMinutes / 60)}h {selected.resolutionMinutes % 60}m
                  {selected.resolvedOnTime ? ' · within 72 hours' : ''}
                </p>}
                {selected.flags?.length > 0 && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-800 uppercase tracking-wider">
                        <Flag className="w-3.5 h-3.5" />
                        <span>Community Abuse Flag ({selected.flags.length})</span>
                      </p>
                      <p className="text-[11px] text-rose-700 mt-1 break-words">
                        Latest reason:{' '}
                        {selected.flags[selected.flags.length - 1]?.reason || 'Reported by citizen'}
                      </p>
                    </div>
                    {isAreaSupervisor && <button
                      type="button"
                      disabled={updating}
                      onClick={handleClearFlags}
                      className="shrink-0 bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1.5 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      Clear Flags
                    </button>}
                  </div>
                )}

                {(selected.photoUrl || selected.resolvedPhotoUrl) && (
                  <div
                    className={`grid gap-2 ${
                      selected.photoUrl && selected.resolvedPhotoUrl ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {selected.photoUrl && (
                      <button type="button" aria-label="View the first photo"
                        onClick={() => setPreviewPhoto(selected.photoUrl)}
                        className="relative rounded-xl overflow-hidden border border-slate-200 cursor-zoom-in group bg-slate-900"
                      >
                        <img
                          src={selected.photoUrl}
                          alt="Before the repair"
                          className="w-full h-36 object-cover group-hover:opacity-90 transition"
                        />
                        <span className="absolute top-2 left-2 bg-slate-950/80 text-white text-[9px] font-bold uppercase px-2 py-0.5 rounded">
                          Before
                        </span>
                      </button>
                    )}
                    {selected.resolvedPhotoUrl && (
                      <button type="button" aria-label="View the finished repair photo"
                        onClick={() => setPreviewPhoto(selected.resolvedPhotoUrl)}
                        className="relative rounded-xl overflow-hidden border-2 border-emerald-500 cursor-zoom-in group bg-slate-900"
                      >
                        <img
                          src={selected.resolvedPhotoUrl}
                          alt="After the repair"
                          className="w-full h-36 object-cover group-hover:opacity-90 transition"
                        />
                        <span className="absolute top-2 left-2 bg-emerald-600 text-white text-[9px] font-bold uppercase px-2 py-0.5 rounded">
                          After Proof
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Workflow Action + Repair Proof */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5 print:hidden">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                    Workflow Action &amp; Resolution Proof
                  </span>

                  <input
                    type="text"
                    aria-label={t('staff.note')}
                    placeholder={t('staff.noteHint')}
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                  />

                  <label className="flex items-center justify-between bg-white border border-dashed border-slate-300 rounded-lg px-3 py-2 cursor-pointer hover:border-[#0B1F3A] transition">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Upload className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{proofFile ? proofFile.name : t('staff.repairPhoto')}</span>
                    </span>
                    <span className="text-[10px] font-bold bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                      Browse
                    </span>
                    <input
                      type="file"
                      aria-label={t('staff.repairPhoto')}
                      accept="image/*"
                      onChange={handleProofChange}
                      className="sr-only"
                    />
                  </label>

                  {proofPreview && (
                    <div className="relative">
                      <img
                        src={proofPreview}
                        alt="Proof preview"
                        className="w-full h-28 object-cover rounded-lg border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setProofFile(null);
                          setProofPreview('');
                        }}
                        className="absolute top-1.5 right-1.5 bg-slate-900/80 text-white text-[10px] font-bold px-2 py-0.5 rounded cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {availableStatuses.filter((s) => s !== selected.status).map((s) => (
                      <button
                        key={s}
                        disabled={updating}
                        onClick={() => updateStatus(s)}
                        className="px-2.5 py-2 text-[10px] font-extrabold uppercase tracking-wider text-white rounded-lg transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                        style={{ backgroundColor: STATUS_COLORS[s] }}
                      >
                        {t('staff.markStatus', { status: getStatusLabel(s) })}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ward Routing & Priority */}
                {isAreaSupervisor && <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3 print:hidden">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                    {t('staff.assignedPriority')}
                  </span>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      {t('staff.ward')}
                    </label>
                    <select
                      disabled={updating || isWardOfficer}
                      value={selected.authorityId?._id || ''}
                      onChange={(e) =>
                        handleManageReport({ authorityId: e.target.value || null })
                      }
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 disabled:opacity-70"
                    >
                      <option value="" disabled={Boolean(user?.jurisdictionId)}>
                        {selected.municipalityId?.name || t('staff.review')}
                      </option>
                      {authorities.map((a) => (
                        <option key={a._id} value={a._id}>
                          {a.name} — {a.department}
                        </option>
                      ))}
                    </select>
                  </div>

                  {canChooseCity && cityQueues.length > 0 && <label className="block text-xs font-bold text-slate-600">
                    {t('staff.cityQueueAssignment')}
                    <select disabled={updating} value={selected.authorityId ? '' : selected.municipalityId?._id || selected.municipalityId || ''}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                      onChange={(event) => handleManageReport({ municipalityId: event.target.value })}>
                      <option value="" disabled>{t('areas.chooseArea')}</option>
                      {cityQueues.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>}

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      {t('staff.priority')}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {['low', 'medium', 'high'].map((p) => {
                        const activePrio = (selected.priority || 'medium') === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            disabled={updating}
                            onClick={() => handleManageReport({ priority: p })}
                            className={`py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border transition cursor-pointer ${
                              activePrio
                                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>}

                {/* GPS & Navigation */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1">
                      <Compass className="w-3 h-3 text-[#0F766E]" /> Geo-Location
                    </span>
                    {selHasCoords && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            copyText(`${selLat.toFixed(6)}, ${selLng.toFixed(6)}`, setCopiedCoords)
                          }
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 hover:text-[#0B1F3A] cursor-pointer"
                        >
                          {copiedCoords ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedCoords ? 'Copied' : 'Copy GPS'}</span>
                        </button>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${selLat},${selLng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0F766E] hover:underline"
                        >
                          <span>Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-800">
                    {selected.address || 'No street address entered'}
                  </p>
                  {selHasCoords && (
                    <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {selLat.toFixed(6)}° N, {selLng.toFixed(6)}° E
                    </p>
                  )}
                </div>

                {/* Citizen & Community Details */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0B1F3A] flex items-center gap-1.5">
                      <span>{t('staff.citizenShort')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E]">
                      <ThumbsUp className="w-3 h-3" />
                      {selected.upvoteCount ?? selected.upvotes?.length ?? 0} upvotes
                    </span>
                  </div>
                  {(selected.authorityId?.name || selected.municipalityId?.name) && (
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 pt-1">
                      <Building2 className="w-3.5 h-3.5 text-[#0B1F3A]" />
                      {selected.authorityId?.name ? `${selected.authorityId.name} (${selected.authorityId.department})` : selected.municipalityId.name}
                    </p>
                  )}
                </div>

                {isAreaSupervisor && reporterContact?.ticketId === selected._id && reporterContact.viewerId === viewerId && (
                  <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 text-sm print:hidden"
                    aria-label={t('staff.reporterContact')}>
                    <h4 className="font-bold text-slate-900">{t('staff.reporterContact')}</h4>
                    {!reporterContact.revealed ? <div className="space-y-2">
                      <p className="text-slate-600">{t('staff.reporterAccessLogged')}</p>
                      <label className="block font-semibold">{t('staff.reporterPurpose')}
                        <select className="atlas-ward-input mt-1" value={contactPurpose} onChange={(event) => setContactPurpose(event.target.value)}>
                          <option value="">{t('staff.choosePurpose')}</option>
                          {['clarify_report', 'coordinate_repair', 'verify_resolution'].map((purpose) => <option key={purpose} value={purpose}>{t(`staff.${purpose}`)}</option>)}
                        </select>
                      </label>
                      <button type="button" className="civic-button civic-button--secondary" disabled={!contactPurpose || loadingContact} onClick={revealContact}>{t('staff.revealContact')}</button>
                    </div> : reporterContact.details ? (
                      <dl className="space-y-2">
                        {[
                          ['name', t('staff.reporterName')],
                          ['email', t('staff.reporterEmail')],
                          ['phone', t('staff.reporterPhone')],
                        ].map(([field, label]) => reporterContact.details[field] && (
                          <div key={field}>
                            <dt className="text-xs font-semibold text-slate-600">{label}</dt>
                            <dd className="break-words font-medium text-slate-900">{reporterContact.details[field]}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : <p className="text-slate-600">{t('staff.reporterUnavailable')}</p>}
                  </section>
                )}

                {/* Audit Trail */}
                <div>
                  <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                    Status Audit Trail
                  </h4>
                  <div className="space-y-2.5 border-l-2 border-slate-200 pl-3 ml-1">
                    {(selected.statusHistory || []).map((h, i) => (
                      <div key={i} className="relative">
                        <span
                          className="w-2.5 h-2.5 rounded-full absolute -left-[19px] top-1 border-2 border-white"
                          style={{ backgroundColor: STATUS_COLORS[h.status] || '#64748b' }}
                        />
                        <p className="text-xs font-bold text-[#0B1F3A]">
                          {getStatusLabel(h.status)}
                        </p>
                        {h.note && <p className="text-[11px] text-slate-600">{h.note}</p>}
                        <p className="text-[10px] text-slate-400">
                          {new Date(h.timestamp).toLocaleString(locale)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {isAreaSupervisor && <div className="p-3 border-t border-slate-200 bg-slate-50 shrink-0 print:hidden">
                <button
                  type="button"
                  onClick={handleDelete}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('staff.remove')}</span>
                </button>
              </div>}
            </motion.aside>
          </>
        )}
      </div>

      {/* Photo Lightbox Modal */}
      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('staff.photoPreview')}
          onClick={() => setPreviewPhoto(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { event.stopPropagation(); setPreviewPhoto(null); }
            else keepDialogFocus(event);
          }}
          className="fixed inset-0 z-[2000] bg-slate-950/90 flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img
            src={previewPhoto}
            alt="Full-size report photo"
            className="max-w-full max-h-full rounded-xl shadow-2xl border border-white/20"
          />
          <button
            ref={photoClose}
            type="button"
            aria-label={t('staff.closePhoto')}
            onClick={() => setPreviewPhoto(null)}
            className="absolute top-5 right-5 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}

function FilterChip({ active, label, count, onClick, tone }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-tone={tone}
      className="civic-metric cursor-pointer border text-xs font-semibold"
    >
      <strong className="tabular-nums">{count}</strong>
      <span>{label}</span>
    </button>
  );
}
