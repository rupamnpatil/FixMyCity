import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import CitizenLayout from './CitizenLayout';
import CitizenFeedPage from './CitizenFeedPage';
import CitizenMapPage from './CitizenMapPage';
import CitizenReportPage from './CitizenReportPage';
import CitizenTicketPage from './CitizenTicketPage';
import CitizenMyReportsPage from './CitizenMyReportsPage';
import CitizenRewardsPage from './CitizenRewardsPage';
import CitizenAlertsPage from './CitizenAlertsPage';
import CitizenProfilePage from './CitizenProfilePage';
import CitizenEmergencyPage from './CitizenEmergencyPage';
import { useAuth } from '../context/AuthContext';

export default function CitizenApp() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route element={<CitizenLayout key={user?.id || user?._id} />}>
        <Route index element={<Navigate to="feed" replace />} />
        <Route path="feed" element={<CitizenFeedPage />} />
        <Route path="map" element={<CitizenMapPage />} />
        <Route path="report" element={<CitizenReportPage />} />
        <Route path="ticket/:id" element={<CitizenTicketPage />} />
        <Route path="my-reports" element={<CitizenMyReportsPage />} />
        <Route path="rewards" element={<CitizenRewardsPage />} />
        <Route path="alerts" element={<CitizenAlertsPage />} />
        <Route path="profile" element={<CitizenProfilePage />} />
        <Route path="emergency" element={<CitizenEmergencyPage />} />
        <Route path="*" element={<Navigate to="feed" replace />} />
      </Route>
    </Routes>
  );
}
