import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ChevronRight, Link2, MapPin, Trash2, UserPlus, Users, X } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import SearchField from '../components/SearchField';
import CityCoverageDialog from './CityCoverageDialog';
import { CATEGORIES } from '../utils/civicConstants';

const parents = { state: null, district: 'state', municipality: 'district' };
const emptyStaff = { name: '', email: '', password: '', assignment: '' };
const controlClass = 'atlas-ward-input mt-1';

export default function AreaStaffPage() {
  const { user } = useAuth();
  const { t, getDepartmentLabel, getCategoryLabel } = useLanguage();
  const { showToast, confirm } = useToast();
  const [params] = useSearchParams();
  const requestedTeam = params.get('team');
  const [areas, setAreas] = useState([]);
  const [teams, setTeams] = useState([]);
  const [staff, setStaff] = useState([]);
  const [areaQuery, setAreaQuery] = useState('');
  const [staffArea, setStaffArea] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(false);
  const [listState, setListState] = useState('loading');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(requestedTeam ? 'staff' : null);
  const [formError, setFormError] = useState('');
  const [categoryAccount, setCategoryAccount] = useState(null);
  const [categoryDraft, setCategoryDraft] = useState(null);
  const [citySetup, setCitySetup] = useState(null);
  const dialog = useRef(null);
  const staffHeading = useRef(null);
  const [areaDraft, setAreaDraft] = useState({ name: '', type: '', parentId: '' });
  const [staffDraft, setStaffDraft] = useState({ ...emptyStaff, assignment: requestedTeam ? `team:${requestedTeam}` : '' });
  const [wardDraft, setWardDraft] = useState({ ward: '', municipalityId: '' });
  const region = user.jurisdictionId;
  const nationalAdmin = user.role === 'admin' && !region && !user.authorityId;

  const areaById = useMemo(() => new Map(areas.map((area) => [area._id, area])), [areas]);
  const areaAncestors = (area) => (area.ancestorIds || []).map((id) => areaById.get(id)?.name).filter(Boolean);
  const areaLabel = (area) => [...areaAncestors(area), area.name].join(' / ');
  const visibleAreas = areas.filter((area) => areaLabel(area).toLowerCase().includes(areaQuery.trim().toLowerCase()));
  const types = Object.keys(parents).filter((type) => !region || areas.some((area) => area.type === parents[type]));
  const wardOptions = teams.filter((team) => !team.wardId && !team.municipalityId);
  const localBodies = areas.filter((area) => area.type === 'municipality');
  const selectedArea = areaById.get(staffArea);
  const formTitle = { area: 'areas.addArea', staff: 'areas.addStaff', official: 'areas.appointOfficial', link: 'areas.linkWard',
    categories: 'areas.complaintAccess' }[form];
  const roleGuide = !region ? 'areas.nationalGuide' : {
    state: 'areas.stateGuide', district: 'areas.districtGuide', municipality: 'areas.cityGuide',
  }[user.jurisdiction?.type];

  useEffect(() => {
    const element = dialog.current;
    if (form && !element.open) element.showModal();
    if (!form && element.open) element.close();
  }, [form]);

  const closeForm = () => {
    setStaffDraft(emptyStaff);
    setForm(null);
  };

  const openForm = (next) => {
    setFormError('');
    setCategoryDraft(null);
    if (next === 'staff' || next === 'official') {
      setStaffDraft({ ...emptyStaff, assignment: selectedArea ? `area:${staffArea}` : '' });
    }
    setForm(next);
  };

  const editCategories = (account) => {
    setFormError('');
    setCategoryAccount(account);
    setCategoryDraft(account.reportCategories ?? null);
    setForm('categories');
  };

  const selectArea = (id) => {
    setStaffArea(staffArea === id ? '' : id);
    setPage(1);
    const heading = staffHeading.current;
    if (heading && heading.getBoundingClientRect().top > window.innerHeight - 72) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    }
  };

  const refreshSetup = useCallback(async (signal) => {
    setLoading(true);
    setFailure(false);
    try {
      const [areaResponse, teamResponse] = await Promise.all([client.get('/jurisdictions', { signal }), client.get('/authorities', { signal })]);
      if (signal?.aborted) return;
      setAreas(areaResponse.data.areas);
      setTeams(teamResponse.data.authorities);
    } catch {
      if (!signal?.aborted) setFailure(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  const refreshStaff = useCallback(async (signal) => {
    setListState('loading');
    try {
      const { data } = await client.get('/jurisdictions/staff', { params: { area: staffArea || undefined, page }, signal });
      if (signal?.aborted) return;
      setStaff(data.staff);
      setPages(data.pages);
      if (page > data.pages) setPage(data.pages);
      setListState('ready');
    } catch {
      if (!signal?.aborted) setListState('error');
    }
  }, [page, staffArea]);

  useEffect(() => {
    const request = new AbortController();
    void refreshSetup(request.signal);
    return () => request.abort();
  }, [refreshSetup]);

  useEffect(() => {
    const request = new AbortController();
    void refreshStaff(request.signal);
    return () => request.abort();
  }, [refreshStaff]);

  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    setSaving(true);
    let refreshCurrentList = true;
    try {
      if (form === 'area') {
        const { data } = await client.post('/jurisdictions', { ...areaDraft, parentId: areaDraft.parentId || null });
        if (data.area?.type === 'municipality' && !region) {
          setStaffArea(data.area._id);
          setPage(1);
          refreshCurrentList = false;
        }
        setAreaDraft({ name: '', type: '', parentId: '' });
      } else if (form === 'staff' || form === 'official') {
        const [kind, id] = staffDraft.assignment.split(':');
        const { name, email, password } = staffDraft;
        await client.post('/jurisdictions/staff', { name, email, password, [kind === 'team' ? 'authorityId' : 'jurisdictionId']: id,
          ...(form === 'official' ? { official: true } : { reportCategories: categoryDraft }) });
        setStaffDraft(emptyStaff);
        const nextArea = kind === 'area' && id === staffArea ? staffArea : '';
        refreshCurrentList = nextArea === staffArea && page === 1;
        setStaffArea(nextArea);
        setPage(1);
      } else if (form === 'link') {
        await client.patch(`/jurisdictions/wards/${wardDraft.ward}`, { municipalityId: wardDraft.municipalityId });
        setWardDraft({ ward: '', municipalityId: '' });
      } else if (form === 'categories') {
        await client.patch(`/jurisdictions/staff/${categoryAccount._id}/report-categories`, { reportCategories: categoryDraft });
        setForm(null);
        showToast(t('areas.saved'), 'success');
        await refreshStaff();
        return;
      }
      setForm(null);
      showToast(t('areas.saved'), 'success');
      await refreshSetup();
      if (refreshCurrentList) await refreshStaff();
    } catch (error) {
      setFormError(error.response?.data?.message || t('areas.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (account) => {
    const isSuspended = !account.isSuspended;
    const action = t(isSuspended ? 'areas.suspend' : 'areas.reactivate');
    if (!(await confirm({ title: action, message: t('areas.confirmStatus', { name: account.name }), confirmLabel: action, danger: isSuspended }))) return;
    setSaving(true);
    try {
      await client.patch(`/jurisdictions/staff/${account._id}`, { isSuspended });
      await refreshStaff();
    } catch (error) {
      showToast(error.response?.data?.message || t('areas.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async ({ path, action, message, reference, onRemoved }) => {
    if (!(await confirm({ title: t(action), message, confirmLabel: t(action), danger: true }))) return;
    setSaving(true);
    try {
      const { data } = await client.delete(path, reference ? { data: { reference } } : undefined);
      await onRemoved(data);
      showToast(t('areas.removed'), 'success');
    } catch (error) {
      showToast(error.response?.data?.message || t('areas.removeError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeArea = (area) => remove({
    path: `/jurisdictions/${area._id}`,
    action: 'areas.removeArea',
    message: t('areas.confirmRemoveArea', { name: areaLabel(area) }),
    onRemoved: async () => {
      setStaffArea((current) => current === area._id ? '' : current);
      setPage(1);
      await refreshSetup();
    },
  });

  const removeStaff = (account) => remove({
    path: `/jurisdictions/staff/${account._id}`,
    action: 'areas.removeStaff',
    message: t('areas.confirmRemoveStaff', { name: account.name }),
    onRemoved: () => refreshStaff(),
  });

  const removeRouting = (area, kind) => {
    const boundary = kind === 'city-coverage';
    return remove({
      path: `/jurisdictions/${area._id}/${kind}`,
      action: boundary ? 'areas.removeBoundary' : 'areas.removeLocation',
      reference: boundary ? area.coverageRef : area.locationRef,
      message: t('areas.confirmRemoveRouting', { name: area.name }),
      onRemoved: ({ area: updated }) => setAreas((current) => current.map((item) => item._id === updated._id ? updated : item)),
    });
  };

  const changeOfficialAppointment = async (account) => {
    const enabled = !account.isAreaOfficial;
    const action = t(enabled ? 'areas.designateOfficial' : 'areas.revokeOfficial');
    if (!(await confirm({ title: action, message: t(enabled ? 'areas.confirmOfficial' : 'areas.confirmRevokeOfficial', { name: account.name }), confirmLabel: action, danger: enabled }))) return;
    setSaving(true);
    try {
      const { data } = await client.patch(`/jurisdictions/staff/${account._id}/official`, { enabled });
      setStaff((current) => current.map((item) => item._id === account._id ? data.user : item));
    } catch (error) {
      showToast(error.response?.data?.message || t('areas.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const changeTeam = async (account, authorityId) => {
    setSaving(true);
    try {
      await client.patch(`/jurisdictions/staff/${account._id}/team`, { authorityId });
      await refreshStaff();
    } catch (error) {
      showToast(error.response?.data?.message || t('areas.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const matchEarlierReports = async (area) => {
    setSaving(true);
    let after = null;
    let count = 0;
    try {
      do {
        const { data } = await client.post(`/jurisdictions/${area._id}/reconcile-reports`, { coverageRef: area.coverageRef, after });
        count += data.matched;
        after = data.next;
      } while (after);
      showToast(count ? t('areas.earlierReportsMatched', { count }) : t('areas.noEarlierReports'), 'success');
    } catch (error) {
      showToast(count ? t('areas.earlierReportsPartial', { count }) : error.response?.data?.message || t('areas.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return <div className="admin-page">
    <div className="admin-page-inner">
      <header className="admin-page-heading">
        <div>
          <h1 className="civic-page-heading">{t('areas.areaNav')}</h1>
          <p className="civic-subtitle mt-1">{t(roleGuide || 'areas.intro')}</p>
        </div>
        <div className="admin-heading-actions">
          {types.length > 0 && <button type="button" disabled={loading || saving || failure} className="civic-button civic-button--secondary" onClick={() => openForm('area')}><MapPin size={16} aria-hidden="true" />{t('areas.addArea')}</button>}
          {!region && wardOptions.length > 0 && localBodies.length > 0 && <button type="button" disabled={saving || failure} className="civic-button civic-button--secondary" onClick={() => openForm('link')}><Link2 size={16} aria-hidden="true" />{t('areas.linkWard')}</button>}
          {nationalAdmin && <button type="button" disabled={loading || saving || failure || !areas.length} className="civic-button civic-button--secondary" onClick={() => openForm('official')}>{t('areas.appointOfficial')}</button>}
          <button type="button" disabled={loading || saving || failure || (!teams.length && !areas.length)} className="civic-button civic-button--primary" onClick={() => openForm('staff')}><UserPlus size={16} aria-hidden="true" />{t('areas.addStaff')}</button>
        </div>
      </header>
      {failure && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">{t('areas.loadError')} <button type="button" onClick={() => refreshSetup()} className="font-bold underline">{t('myReports.retry')}</button></p>}
      <dialog ref={dialog} className="admin-dialog" aria-labelledby="staff-form-heading" onCancel={(event) => {
        event.preventDefault();
        if (!saving) closeForm();
      }}>
        {form && <form onSubmit={submit}>
          <header className="admin-dialog-heading">
            <h2 id="staff-form-heading" className="text-xl font-bold">{t(formTitle)}</h2>
            <button type="button" disabled={saving} className="civic-icon-button" aria-label={t('common.close')} onClick={closeForm}><X size={18} aria-hidden="true" /></button>
          </header>
          <div className="admin-dialog-body">
            {loading && <p role="status" className="atlas-muted text-sm">{t('common.loading')}</p>}
            {failure && <p role="alert" className="text-sm text-rose-800">{t('areas.loadError')} <button type="button" onClick={() => refreshSetup()} className="font-bold underline">{t('myReports.retry')}</button></p>}
            <fieldset disabled={saving || loading || failure} className="min-w-0 space-y-4">
              {form === 'area' && <>
                <label className="block text-sm font-semibold">{t('areas.type')}<select required className={controlClass} value={areaDraft.type} onChange={(e) => setAreaDraft({ ...areaDraft, type: e.target.value, parentId: '' })}>
                  <option value="">{t('areas.chooseType')}</option>{types.map((type) => <option key={type} value={type}>{t(`areas.${type}`)}</option>)}
                </select></label>
                {parents[areaDraft.type] && <label className="block text-sm font-semibold">{t('areas.parent')}<select required className={controlClass} value={areaDraft.parentId} onChange={(e) => setAreaDraft({ ...areaDraft, parentId: e.target.value })}>
                  <option value="">{t('areas.chooseArea')}</option>{areas.filter((area) => area.type === parents[areaDraft.type]).map((area) => <option key={area._id} value={area._id}>{areaLabel(area)}</option>)}
                </select></label>}
                <label className="block text-sm font-semibold">{t('areas.name')}<input required maxLength={100} className={controlClass} value={areaDraft.name} onChange={(e) => setAreaDraft({ ...areaDraft, name: e.target.value })} /></label>
              </>}
              {(form === 'staff' || form === 'official') && <>
                {form === 'official' && <p className="atlas-muted text-sm">{t('areas.officialCheck')}</p>}
                {[['name', 'text', 100], ['email', 'email', 254], ['password', 'password', 72]].map(([key, type, limit]) => <label key={key} className="block text-sm font-semibold">{t(`areas.staff_${key}`)}<input required type={type} maxLength={limit} autoComplete={type === 'password' ? 'new-password' : 'off'} className={controlClass} value={staffDraft[key]} onChange={(e) => setStaffDraft({ ...staffDraft, [key]: e.target.value })} /></label>)}
                <label className="block text-sm font-semibold">{t(form === 'official' ? 'areas.officialOffice' : 'areas.assignment')}<select required className={controlClass} value={staffDraft.assignment} onChange={(e) => setStaffDraft({ ...staffDraft, assignment: e.target.value })}>
                  <option value="">{t('areas.chooseArea')}</option>
                  {areas.map((area) => <option key={area._id} value={`area:${area._id}`}>{areaLabel(area)} · {t(`areas.${form === 'official' ? `official_${area.type}` : area.type}`)}</option>)}
                  {form === 'staff' && <optgroup label={t('staff.wardDepartments')}>{teams.map((team) => <option key={team._id} value={`team:${team._id}`}>{team.wardName || team.name} · {getDepartmentLabel(team.department)}</option>)}</optgroup>}
                </select></label>
              </>}
              {(form === 'staff' || form === 'categories') && <>
                {form === 'categories' && <p className="font-semibold">{categoryAccount.name}</p>}
                <label className="block text-sm font-semibold">{t('areas.complaintAccess')}
                  <select className={controlClass} value={categoryDraft === null ? 'all' : 'selected'}
                    onChange={(event) => setCategoryDraft(event.target.value === 'all' ? null : [])}>
                    <option value="all">{t('areas.allCategories')}</option>
                    <option value="selected">{t('areas.selectedCategories')}</option>
                  </select>
                </label>
                {categoryDraft !== null && <div className="grid gap-2 sm:grid-cols-2">
                  {CATEGORIES.map(({ id }) => <label key={id} className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={categoryDraft.includes(id)} onChange={(event) => {
                      const checked = event.target.checked;
                      setCategoryDraft((current) => checked ? [...current, id] : current.filter((category) => category !== id));
                    }} />
                    {getCategoryLabel(id)}
                  </label>)}
                </div>}
                <p className="atlas-muted text-sm">{t(categoryDraft?.length === 0 ? 'areas.noCategories' : 'areas.categoryScope')}</p>
              </>}
              {form === 'link' && <>
                <label className="block text-sm font-semibold">{t('staff.ward')}<select required className={controlClass} value={wardDraft.ward} onChange={(e) => setWardDraft({ ...wardDraft, ward: e.target.value })}><option value="">{t('areas.chooseArea')}</option>{wardOptions.map((ward) => <option key={ward._id} value={ward._id}>{ward.name}</option>)}</select></label>
                <label className="block text-sm font-semibold">{t('areas.municipality')}<select required className={controlClass} value={wardDraft.municipalityId} onChange={(e) => setWardDraft({ ...wardDraft, municipalityId: e.target.value })}><option value="">{t('areas.chooseArea')}</option>{localBodies.map((area) => <option key={area._id} value={area._id}>{areaLabel(area)}</option>)}</select></label>
              </>}
            </fieldset>
          </div>
          <footer className="admin-dialog-footer">
            {formError && <p role="alert" className="w-full text-sm text-rose-800">{formError}</p>}
            <button type="button" disabled={saving} className="civic-button civic-button--secondary" onClick={closeForm}>{t('common.cancel')}</button>
            <button type="submit" disabled={saving || loading || failure} className="civic-button civic-button--primary">{t(saving ? 'profileUI.saving' : 'areas.save')}</button>
          </footer>
        </form>}
      </dialog>
      {citySetup && <CityCoverageDialog area={citySetup.area} hierarchy={areaLabel(citySetup.area)} mode={citySetup.mode} onClose={() => setCitySetup(null)} onSaved={(area) => {
        setAreas((previous) => previous.map((item) => item._id === area._id ? area : item));
        setCitySetup(null);
        showToast(t('areas.saved'), 'success');
        if (area.coverageRef && area.coverageRef !== citySetup.area.coverageRef) void matchEarlierReports(area);
      }} />}
      <div className="admin-directory">
        <section className="civic-panel min-w-0 overflow-hidden" aria-labelledby="areas-directory-heading">
          <header className="admin-panel-header space-y-3">
            <h2 id="areas-directory-heading" className="flex items-center gap-2 font-bold"><MapPin size={17} aria-hidden="true" />{t('areas.list')}</h2>
            <SearchField label={t('areas.find')} placeholder={t('areas.find')} value={areaQuery} onChange={setAreaQuery} />
          </header>
          {loading && <p role="status" className="admin-directory-state">{t('common.loading')}</p>}
          {!loading && !failure && visibleAreas.length === 0 && <p role="status" className="admin-directory-state">{t('areas.noAreas')}</p>}
          <ul className="admin-area-list">
            {visibleAreas.map((area) => <li key={area._id}><button type="button" aria-label={areaLabel(area)} aria-pressed={staffArea === area._id} onClick={() => selectArea(area._id)}>
              <span className="admin-row-icon"><MapPin size={16} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 break-words"><span className="block font-semibold">{area.name}</span>
                <small className="atlas-muted block">{[...areaAncestors(area), t(`areas.${area.type}`)].join(' · ')}</small>
              </span>
              {staffArea === area._id ? <Check size={16} className="shrink-0" aria-hidden="true" /> : <ChevronRight size={16} className="shrink-0" aria-hidden="true" />}
            </button></li>)}
          </ul>
        </section>
        <section className="civic-panel min-w-0 overflow-hidden" aria-labelledby="staff-directory-heading">
          <header className="admin-panel-header">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 ref={staffHeading} id="staff-directory-heading" tabIndex={-1} className="flex items-center gap-2 font-bold"><Users size={17} aria-hidden="true" />{t('areas.staffList')}</h2>
              {selectedArea && <button type="button" className="admin-filter-chip" onClick={() => { setStaffArea(''); setPage(1); }}><X size={14} aria-hidden="true" />{t('areas.allStaff')}</button>}
            </div>
            {selectedArea && <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="atlas-muted break-words text-sm">{areaLabel(selectedArea)}</p>
              {selectedArea._id !== region && <button type="button" className="civic-button civic-button--secondary" disabled={saving} onClick={() => removeArea(selectedArea)}>
                <Trash2 size={15} className="text-rose-800" aria-hidden="true" />{t('areas.removeArea')}
              </button>}
            </div>}
            {selectedArea?.type === 'municipality' && <div className="mt-3 space-y-2">
              <p className="atlas-muted break-words text-sm">{t(selectedArea.coverageRef ? 'areas.coverageActive' : selectedArea.locationRef ? 'areas.cityLocationActive' : 'areas.locationMissing')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="civic-button civic-button--primary" onClick={() => setCitySetup({ area: selectedArea, mode: 'catalog' })}>
                  <MapPin size={16} aria-hidden="true" />{t('areas.boundaryCatalog')}
                </button>
                <button type="button" className="civic-button civic-button--secondary" onClick={() => setCitySetup({ area: selectedArea, mode: 'location' })}>
                  {t('areas.cityLocation')}
                </button>
                {!region && (
                  <button type="button" className="civic-button civic-button--secondary" onClick={() => setCitySetup({ area: selectedArea, mode: 'coverage' })}>
                    {t('areas.cityCoverage')}
                  </button>
                )}
                {selectedArea.coverageRef && <button type="button" disabled={saving} className="civic-button civic-button--secondary" onClick={() => matchEarlierReports(selectedArea)}>
                  {t('areas.matchEarlierReports')}
                </button>}
              </div>
              {selectedArea.coverageRef && <p className="atlas-muted text-sm">{t('areas.matchEarlierReportsHelp')}</p>}
              {selectedArea.locationLabel && <p className="atlas-muted break-words text-sm">{selectedArea.locationLabel}</p>}
              {(selectedArea.coverageRef || selectedArea.locationRef) && <div className="flex flex-wrap gap-x-4 gap-y-2">
                {selectedArea.coverageRef && <button type="button" disabled={saving} className="py-2 text-sm font-semibold text-rose-800 hover:underline" onClick={() => removeRouting(selectedArea, 'city-coverage')}>{t('areas.removeBoundary')}</button>}
                {selectedArea.locationRef && <button type="button" disabled={saving} className="py-2 text-sm font-semibold text-rose-800 hover:underline" onClick={() => removeRouting(selectedArea, 'city-location')}>{t('areas.removeLocation')}</button>}
              </div>}
            </div>}
          </header>
          {listState === 'loading' && <p role="status" className="admin-directory-state">{t('areas.loading')}</p>}
          {listState === 'error' && <p role="alert" className="admin-directory-state text-rose-800">{t('areas.loadError')} <button type="button" className="font-bold underline" onClick={() => refreshStaff()}>{t('myReports.retry')}</button></p>}
          {listState === 'ready' && <>
            {staff.length === 0 && <div className="admin-empty-state"><span className="atlas-tile-icon"><Users size={21} aria-hidden="true" /></span><p>{t('areas.noStaff')}</p></div>}
            <ul className="admin-staff-list">
              {staff.map((account) => <li key={account._id} className="admin-staff-row">
                <span className="admin-row-icon font-bold" aria-hidden="true">{Array.from(account.name || account.email || '?')[0]?.toLocaleUpperCase()}</span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="break-words font-bold">{account.name}</h3>
                    <span className="admin-account-status" data-suspended={Boolean(account.isSuspended)}>{t(account.isSuspended ? 'staff.suspended' : 'staff.active')}</span>
                  </div>
                  <p className="atlas-muted break-words text-sm">{account.email}</p>
                  <p className="atlas-muted mt-1 break-words text-sm">{account.jurisdictionId ? `${account.jurisdictionId.name} · ${t(account.isAreaOfficial ? `areas.official_${account.jurisdictionId.type}` : 'areas.operationsStaff')}` : account.authorityId ? `${account.authorityId.name} · ${getDepartmentLabel(account.authorityId.department)}` : t('staff.unassigned')}</p>
                  <p className="atlas-muted mt-1 break-words text-sm">{account.isAreaOfficial || !account.reportCategories
                    ? t('areas.allCategories') : account.reportCategories.map(getCategoryLabel).join(', ') || t('areas.noCategories')}</p>
                </div>
                <div className="admin-staff-actions flex flex-wrap gap-2">
                  {!account.isAreaOfficial && <button type="button" disabled={saving} className="civic-button civic-button--secondary"
                    onClick={() => editCategories(account)}>{t('areas.complaintAccess')}</button>}
                  {account.authorityId && teams.some((team) => team._id !== account.authorityId._id) && <select
                    aria-label={t('areas.changeTeam', { name: account.name })} disabled={saving} className="atlas-ward-input"
                    value={account.authorityId._id} onChange={(event) => changeTeam(account, event.target.value)}>
                    {teams.map((team) => <option key={team._id} value={team._id}>{team.name} · {getDepartmentLabel(team.department)}</option>)}
                  </select>}
                  {nationalAdmin && account.jurisdictionId && !account.isSuspended && <button type="button" disabled={saving}
                    className="civic-button civic-button--secondary" onClick={() => changeOfficialAppointment(account)}>
                    {t(account.isAreaOfficial ? 'areas.revokeOfficial' : 'areas.designateOfficial')}
                  </button>}
                  <button type="button" disabled={saving} className="civic-button civic-button--secondary" onClick={() => changeStatus(account)}>{t(account.isSuspended ? 'areas.reactivate' : 'areas.suspend')}</button>
                  <button type="button" disabled={saving} className="civic-button civic-button--secondary" onClick={() => removeStaff(account)}>
                    <Trash2 size={15} className="text-rose-800" aria-hidden="true" />{t('areas.removeStaff')}
                  </button>
                </div>
              </li>)}
            </ul>
            {pages > 1 && <div className="admin-pagination"><button className="civic-button civic-button--secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('staff.previous')}</button><span>{t('staff.page', { page, total: pages })}</span><button className="civic-button civic-button--secondary" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('staff.next')}</button></div>}
          </>}
        </section>
      </div>
    </div>
  </div>;
}
