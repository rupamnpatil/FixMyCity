import React, { useEffect, useState, useMemo } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  Users,
  ShieldCheck,
  UserPlus,
  UserX,
  Search,
  Trash2,
  Ban,
  CheckCircle2,
  X,
  ShieldAlert,
} from 'lucide-react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SkeletonList from '../components/SkeletonList';
import { demoMode } from '../services/config';

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const { showToast, confirm } = useToast();
  const isWardOfficer = Boolean(currentUser?.authorityId);

  const [users, setUsers] = useState([]);
  const [authorities, setAuthorities] = useState([]);
  const [loading, setLoading] = useState(true);
  const { t, getDepartmentLabel } = useLanguage();
  const [params] = useSearchParams();
  const requestedTeam = params.get('team') || '';
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [showOfficerForm, setShowOfficerForm] = useState(demoMode && Boolean(requestedTeam));
  const [officerName, setOfficerName] = useState('');
  const [officerEmail, setOfficerEmail] = useState('');
  const [officerPassword, setOfficerPassword] = useState('');
  const [officerAuthorityId, setOfficerAuthorityId] = useState(requestedTeam);
  const [creating, setCreating] = useState(false);
  const [savingCorporator, setSavingCorporator] = useState(null);

  const teamOptions = authorities.filter((entry) => !entry.wardId).map((ward) => (
    <optgroup key={ward._id} label={ward.name}>
      {[ward, ...authorities.filter((team) => team.wardId === ward._id)].map((team) => (
        <option key={team._id} value={team._id}>{ward.name} · {getDepartmentLabel(team.department)}</option>
      ))}
    </optgroup>
  ));

  const fetchData = async () => {
    try {
      const [usersRes, authRes] = await Promise.all([
        client.get('/users'),
        client.get('/authorities'),
      ]);
      setUsers(usersRes.data.users || []);
      setAuthorities(authRes.data.authorities || []);
    } catch (err) {
      console.log(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isWardOfficer) {
      fetchData();
    } else {
      setLoading(false);
    }
  }, [isWardOfficer]);

  const filtered = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (statusFilter === 'suspended' && !u.isSuspended) return false;
      if (statusFilter === 'active' && u.isSuspended) return false;
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const match =
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.phone?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [users, roleFilter, statusFilter, search]);

  const stats = useMemo(() => {
    const total = users.length;
    const admins = users.filter((u) => u.role === 'admin').length;
    const verified = users.filter((u) => u.isEmailVerified || u.isPhoneVerified).length;
    const suspended = users.filter((u) => u.isSuspended).length;
    return { total, admins, verified, suspended };
  }, [users]);

  const handleCreateOfficer = async (e) => {
    e.preventDefault();
    const scope = demoMode ? officerAuthorityId : 'citywide';
    if (scope !== 'citywide' && !authorities.some(({ _id }) => _id === scope)) return;
    setCreating(true);
    try {
      const res = await client.post('/users/admin', {
        name: officerName.trim(),
        email: officerEmail.trim(),
        password: officerPassword,
        authorityId: scope === 'citywide' ? null : scope,
      });
      setUsers((prev) => [res.data.user, ...prev]);
      setOfficerName('');
      setOfficerEmail('');
      setOfficerPassword('');
      setOfficerAuthorityId('');
      setShowOfficerForm(false);
      showToast(t(demoMode ? 'areas.saved' : 'staff.superAccountCreated'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to create officer account.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleSuspend = async (targetUser) => {
    const nextSuspended = !targetUser.isSuspended;
    const actionLabel = nextSuspended ? 'Suspend' : 'Reactivate';
    const ok = await confirm({
      title: `${actionLabel} Account?`,
      message: `${actionLabel} ${targetUser.name} (${targetUser.email})?`,
      confirmLabel: actionLabel,
      danger: nextSuspended,
    });
    if (!ok) return;

    try {
      const res = await client.patch(`/users/${targetUser._id}/status`, {
        isSuspended: nextSuspended,
      });
      setUsers((prev) =>
        prev.map((u) => (u._id === targetUser._id ? { ...u, ...res.data.user } : u))
      );
      showToast(`Account ${nextSuspended ? 'suspended' : 'reactivated'}.`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update status.', 'error');
    }
  };

  const handleAssignWard = async (targetUser, authorityId) => {
    try {
      const res = await client.patch(`/users/${targetUser._id}/status`, {
        authorityId: authorityId || null,
      });
      setUsers((prev) =>
        prev.map((u) => (u._id === targetUser._id ? { ...u, ...res.data.user } : u))
      );
      showToast(t('staff.departmentAssigned'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to assign ward.', 'error');
    }
  };

  const assignCorporator = async (userId, wardId) => {
    setSavingCorporator(userId);
    try {
      const { data } = await client.patch(`/users/${userId}/status`, { representativeWardId: wardId || null });
      setUsers((previous) => previous.map((user) => user._id === userId ? { ...user, ...data.user } : user));
      showToast('Ward corporator alerts updated.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not update ward alerts.', 'error');
    } finally {
      setSavingCorporator(null);
    }
  };

  const handleDeleteUser = async (targetUser) => {
    const ok = await confirm({
      title: 'Delete User Permanently?',
      message: `Delete ${targetUser.name} (${targetUser.email}) and all their filed reports? This cannot be undone.`,
      confirmLabel: 'Delete Permanently',
      danger: true,
    });
    if (!ok) return;

    try {
      await client.delete(`/users/${targetUser._id}`);
      setUsers((prev) => prev.filter((u) => u._id !== targetUser._id));
      showToast('User and associated records removed.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Delete failed.', 'error');
    }
  };

  if (isWardOfficer) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F4F6F9] p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center space-y-2 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-sm font-extrabold text-[#0B1F3A]">{t('staff.needsSuper')}</h2>
          <p className="text-xs text-slate-500">
            Only super admins can add staff or manage these accounts.
          </p>
        </div>
      </div>
    );
  }

  if (!demoMode && requestedTeam) return <Navigate replace to={`/admin/areas?team=${encodeURIComponent(requestedTeam)}`} />;

  return (
    <div className="admin-page">
      <div className="admin-page-inner">
        <header className="admin-page-heading">
          <div>
            <h1 className="civic-page-heading">{t('staff.people')}</h1>
            <p className="civic-subtitle mt-1">{t(demoMode ? 'staff.peopleIntro' : 'staff.peopleAccountsIntro')}</p>
          </div>
          <button
            onClick={() => setShowOfficerForm((v) => !v)}
            aria-expanded={showOfficerForm}
            className="civic-button civic-button--primary shrink-0"
          >
            {showOfficerForm ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            <span>{showOfficerForm ? t('staff.closeForm') : t(demoMode ? 'staff.staffAdd' : 'staff.addSuperAccount')}</span>
          </button>
        </header>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <SummaryTile icon={Users} label={t('staff.accounts')} value={stats.total} tone="navy" />
          <SummaryTile icon={CheckCircle2} label={t('staff.verified')} value={stats.verified} tone="emerald" />
          <SummaryTile icon={ShieldCheck} label={t('staff.officers')} value={stats.admins} tone="teal" />
          <SummaryTile icon={UserX} label={t('staff.suspended')} value={stats.suspended} tone="rose" />
        </div>

        {showOfficerForm && (
          <form
            onSubmit={handleCreateOfficer}
            className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4"
          >
            <h2 className="text-base font-bold">
              {t(demoMode ? 'staff.staffCreate' : 'staff.addSuperAccount')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                aria-label={t('areas.staff_name')}
                placeholder="Officer Full Name"
                value={officerName}
                onChange={(e) => setOfficerName(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold"
                required
              />
              <input
                type="email"
                aria-label={t('areas.staff_email')}
                placeholder="Official Email"
                value={officerEmail}
                onChange={(e) => setOfficerEmail(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold"
                required
              />
              <input
                type="password"
                aria-label={t('areas.staff_password')}
                autoComplete="new-password"
                placeholder="Temporary Password (min 8 chars)"
                value={officerPassword}
                onChange={(e) => setOfficerPassword(e.target.value)}
                minLength={8}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold"
                required
              />
              {demoMode && <select
                aria-label="Officer access scope"
                required
                value={officerAuthorityId}
                onChange={(e) => setOfficerAuthorityId(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-700"
              >
                <option value="" disabled>{t('staff.selectDepartmentTeam')}</option>
                {teamOptions}
                <option value="citywide">{t('staff.citywide')}</option>
              </select>}
            </div>
            <button
              type="submit"
              disabled={creating || (demoMode && !authorities.some(({ _id }) => _id === officerAuthorityId) && officerAuthorityId !== 'citywide')}
              className="bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold px-5 py-2 rounded-lg transition disabled:opacity-50 cursor-pointer"
            >
              {t(creating ? 'profileUI.saving' : 'areas.save')}
            </button>
          </form>
        )}

        <div className="bg-white p-3 rounded-xl border border-slate-200 flex gap-3 items-center flex-wrap">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search name, email, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="">{t('staff.roleAll')}</option>
            <option value="citizen">{t('staff.citizens')}</option>
            <option value="admin">{t('staff.staffOnly')}</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="">{t('staff.statuses')}</option>
            <option value="active">{t('staff.active')}</option>
            <option value="suspended">{t('staff.suspended')}</option>
          </select>
          <span className="ml-auto text-[11px] font-bold text-slate-500 tabular-nums">
            Showing {filtered.length} of {users.length}
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          {loading ? (
            <div className="p-4">
              <SkeletonList count={5} heightClass="h-16" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-xs font-semibold text-slate-400">
              No matching accounts found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">{t('staff.user')}</th>
                    <th className="py-3 px-4">{t('staff.roleWard')}</th>
                    <th className="py-3 px-4">{t('staff.verification')}</th>
                    <th className="py-3 px-4">{t('staff.activity')}</th>
                    <th className="py-3 px-4">{t('staff.statusLabel')}</th>
                    <th className="py-3 px-4 text-right">{t('staff.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filtered.map((u) => {
                    const isSelf = String(u._id) === String(currentUser?._id || currentUser?.id);
                    const verified = Boolean(u.isEmailVerified || u.isPhoneVerified);
                    return (
                      <tr key={u._id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <p className="font-bold text-[#0B1F3A]">
                            {u.name} {isSelf && <span className="text-[#0F766E]">(You)</span>}
                          </p>
                          <p className="text-[11px] text-slate-500">{u.email}</p>
                          {u.phone && <p className="text-[10px] text-slate-400">{u.phone}</p>}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                              u.role === 'admin'
                                ? 'bg-[#0B1F3A] text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {u.role}
                          </span>
                          {u.role === 'admin' && !isSelf && !u.jurisdictionId && (
                            <select
                              aria-label={t('staff.selectDepartmentTeam')}
                              value={u.authorityId?._id || ''}
                              onChange={(e) => handleAssignWard(u, e.target.value)}
                              className="mt-1.5 block bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[11px] font-semibold text-slate-700"
                            >
                              <option value="">{t('staff.citywide')}</option>
                              {teamOptions}
                            </select>
                          )}
                          {u.role === 'citizen' && verified && !u.isSuspended && (
                            <label className="mt-2 block font-semibold text-slate-600">
                              Ward corporator alerts
                              <select
                                value={u.representativeWardId || ''}
                                disabled={Boolean(savingCorporator)}
                                onChange={(e) => assignCorporator(u._id, e.target.value)}
                                className="mt-1 block max-w-52 rounded border border-slate-200 bg-slate-50 px-2 py-1.5"
                              >
                                <option value="">No ward assigned</option>
                                {authorities.filter((ward) => !ward.wardId).map((ward) => <option key={ward._id} value={ward._id}>{ward.name}</option>)}
                              </select>
                            </label>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {verified ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                              <CheckCircle2 className="w-3 h-3" /> Verified
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">
                              Unverified
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 tabular-nums">
                          <p className="font-bold text-slate-700">{u.reportCount || 0} reports</p>
                          <p className="text-[11px] text-[#0F766E] font-bold">
                            {u.points || 0} pts
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          {u.isSuspended ? (
                            <span className="text-[10px] font-extrabold bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full">
                              SUSPENDED
                            </span>
                          ) : (
                            <span className="text-[10px] font-extrabold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                              ACTIVE
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          {u.jurisdictionId && <Link to="/admin/areas" className="font-semibold text-teal-800 underline">{t('areas.areaNav')}</Link>}
                          {!isSelf && !u.jurisdictionId && (
                            <>
                              <button
                                onClick={() => handleToggleSuspend(u)}
                                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg transition cursor-pointer ${
                                  u.isSuspended
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-50 hover:bg-amber-100 text-amber-700'
                                }`}
                              >
                                <Ban className="w-3 h-3" />
                                <span>{u.isSuspended ? 'Reactivate' : 'Suspend'}</span>
                              </button>
                              <button
                                onClick={() => handleDeleteUser(u)}
                                title="Delete user"
                                className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SummaryTile({ icon: Icon, label, value, tone }) {
  const toneStyles = {
    navy: 'bg-[#0B1F3A] text-white',
    emerald: 'bg-emerald-600 text-white',
    teal: 'bg-[#0F766E] text-white',
    rose: 'bg-rose-600 text-white',
  }[tone];

  return (
    <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between">
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
          {label}
        </p>
        <p className="text-xl font-black text-[#0B1F3A] tabular-nums mt-0.5">{value}</p>
      </div>
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${toneStyles}`}>
        <Icon className="w-4 h-4" />
      </div>
    </div>
  );
}
