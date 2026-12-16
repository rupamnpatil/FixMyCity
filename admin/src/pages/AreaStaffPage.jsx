import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ChevronRight, Link2, MapPin, UserPlus, Users, X } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import SearchField from '../components/SearchField';
import CityCoverageDialog from './CityCoverageDialog';

const parents = { state: null, district: 'state', municipality: 'district' };
const emptyStaff = { name: '', email: '', password: '', assignment: '' };
const controlClass = 'atlas-ward-input mt-1';

export default function AreaStaffPage() {
  const { user } = useAuth();
  const { t, getDepartmentLabel } = useLanguage();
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
  const [citySetup, setCitySetup] = useState(null);
  const dialog = useRef(null);
  const staffHeading = useRef(null);
  const [areaDraft, setAreaDraft] = useState({ name: '', type: '', parentId: '' });
  const [staffDraft, setStaffDraft] = useState({ ...emptyStaff, assignment: requestedTeam ? `team:${requestedTeam}` : '' });
  const [wardDraft, setWardDraft] = useState({ ward: '', municipalityId: '' });
  const region = user.jurisdictionId;

  const areaById = useMemo(() => new Map(areas.map((area) => [area._id, area])), [areas]);
  const areaAncestors = (area) => (area.ancestorIds || []).map((id) => areaById.get(id)?.name).filter(Boolean);
  const areaLabel = (area) => [...areaAncestors(area), area.name].join(' / ');
  const visibleAreas = areas.filter((area) => areaLabel(area).toLowerCase().includes(areaQuery.trim().toLowerCase()));
  const types = Object.keys(parents).filter((type) => !region || areas.some((area) => area.type === parents[type]));
  const wardOptions = teams.filter((team) => !team.wardId && !team.municipalityId);
  const localBodies = areas.filter((area) => area.type === 'municipality');
  const selectedArea = areaById.get(staffArea);
  const canReviewCoverage = !region || ['state', 'district'].includes(user.jurisdiction?.type);
  const formTitle = { area: 'areas.addArea', staff: 'areas.addStaff', link: 'areas.linkWard' }[form];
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
    if (next === 'staff') {
      setStaffDraft({ ...emptyStaff, assignment: selectedArea && staffArea !== region ? `area:${staffArea}` : '' });
    }
    setForm(next);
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
      } else if (form === 'staff') {
        const [kind, id] = staffDraft.assignment.split(':');
        const { name, email, password } = staffDraft;
        await client.post('/jurisdictions/staff', { name, email, password, [kind === 'team' ? 'authorityId' : 'jurisdictionId']: id });
        setStaffDraft(emptyStaff);
        const nextArea = kind === 'area' && id === staffArea ? staffArea : '';
        refreshCurrentList = nextArea === staffArea && page === 1;
        setStaffArea(nextArea);
        setPage(1);
      } else if (form === 'link') {
        await client.patch(`/jurisdictions/wards/${wardDraft.ward}`, { municipalityId: wardDraft.municipalityId });
        setWardDraft({ ward: '', municipalityId: '' });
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
          <button type="button" disabled={loading || saving || failure || (teams.length === 0 && !areas.some((area) => area._id !== region))} className="civic-button civic-button--primary" onClick={() => openForm('staff')}><UserPlus size={16} aria-hidden="true" />{t('areas.addStaff')}</button>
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
              {form === 'staff' && <>
                {[['name', 'text', 100], ['email', 'email', 254], ['password', 'password', 72]].map(([key, type, limit]) => <label key={key} className="block text-sm font-semibold">{t(`areas.staff_${key}`)}<input required type={type} maxLength={limit} autoComplete={type === 'password' ? 'new-password' : 'off'} className={controlClass} value={staffDraft[key]} onChange={(e) => setStaffDraft({ ...staffDraft, [key]: e.target.value })} /></label>)}
                <label className="block text-sm font-semibold">{t('areas.assignment')}<select required className={controlClass} value={staffDraft.assignment} onChange={(e) => setStaffDraft({ ...staffDraft, assignment: e.target.value })}>
                  <option value="">{t('areas.chooseArea')}</option>
                  <optgroup label={t('areas.areaAdmins')}>{areas.filter((area) => area._id !== region).map((area) => <option key={area._id} value={`area:${area._id}`}>{areaLabel(area)} · {t(`areas.${area.type}`)}</option>)}</optgroup>
                  <optgroup label={t('staff.wardDepartments')}>{teams.map((team) => <option key={team._id} value={`team:${team._id}`}>{team.wardName || team.name} · {getDepartmentLabel(team.department)}</option>)}</optgroup>
                </select></label>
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
            {selectedArea && <p className="atlas-muted mt-2 break-words text-sm">{areaLabel(selectedArea)}</p>}
            {selectedArea?.type === 'municipality' && <div className="mt-3 space-y-2">
              <p className="atlas-muted break-words text-sm">{t(selectedArea.coverageRef ? 'areas.coverageActive' : selectedArea.locationRef ? 'areas.cityLocationActive' : 'areas.locationMissing')}</p>
              {canReviewCoverage && <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="civic-button civic-button--primary" onClick={() => setCitySetup({ area: selectedArea, mode: 'catalog' })}>
                  <MapPin size={16} aria-hidden="true" />{t('areas.boundaryCatalog')}
                </button>
                {!region && <>
                  <button type="button" className="civic-button civic-button--secondary" onClick={() => setCitySetup({ area: selectedArea, mode: 'location' })}>
                    {t('areas.cityLocation')}
                  </button>
                  <button type="button" className="civic-button civic-button--secondary" onClick={() => setCitySetup({ area: selectedArea, mode: 'coverage' })}>
                    {t('areas.cityCoverage')}
                  </button>
                </>}
              </div>}
              {selectedArea.locationLabel && <p className="atlas-muted break-words text-sm">{selectedArea.locationLabel}</p>}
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
                  <p className="atlas-muted mt-1 break-words text-sm">{account.jurisdictionId ? `${account.jurisdictionId.name} · ${t(`areas.${account.jurisdictionId.type}`)}` : account.authorityId ? `${account.authorityId.name} · ${getDepartmentLabel(account.authorityId.department)}` : t('staff.unassigned')}</p>
                </div>
                <button type="button" disabled={saving} className="civic-button civic-button--secondary justify-self-start" onClick={() => changeStatus(account)}>{t(account.isSuspended ? 'areas.reactivate' : 'areas.suspend')}</button>
              </li>)}
            </ul>
            {pages > 1 && <div className="admin-pagination"><button className="civic-button civic-button--secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('staff.previous')}</button><span>{t('staff.page', { page, total: pages })}</span><button className="civic-button civic-button--secondary" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('staff.next')}</button></div>}
          </>}
        </section>
      </div>
    </div>
  </div>;
}
