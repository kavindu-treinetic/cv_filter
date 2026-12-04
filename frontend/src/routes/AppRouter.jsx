import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from '../shared/services/session.js';
import DashboardLayout from '../layouts/DashboardLayout';
import AuthPage from '../features/auth/pages/AuthPage';
import ApplicantPage from '../features/applicant/pages/ApplicantPage';
import GapAnalysisPage from '../features/applicant/pages/GapAnalysisPage';
import RoadmapPage from '../features/applicant/pages/RoadmapPage';
import RecommendationsPage from '../features/applicant/pages/RecommendationsPage';
import HistoryPage from '../features/applicant/pages/HistoryPage';
import RecruiterPage from '../features/recruiter/pages/RecruiterPage';
import PostingsPage from '../features/recruiter/pages/PostingsPage';
import PostingDetailPage from '../features/recruiter/pages/PostingDetailPage';
import EvaluationPage from '../features/recruiter/pages/EvaluationPage';
import SkillGraphPage from '../features/recruiter/pages/SkillGraphPage';
import FilesPage from '../features/files/pages/FilesPage';
import JobsPage from '../features/jobs/pages/JobsPage';

export default function AppRouter() {
  const { user } = useSession();
  return (
    <BrowserRouter>
      {!user ? (
        <Routes><Route path="*" element={<AuthPage />} /></Routes>
      ) : (
        <Routes>
          <Route element={<DashboardLayout />}>
            {user.role === 'applicant' ? (
              <>
                <Route index element={<ApplicantPage />} />
                <Route path="gap" element={<GapAnalysisPage />} />
                <Route path="gap/:id" element={<GapAnalysisPage />} />
                <Route path="roadmap" element={<RoadmapPage />} />
                <Route path="roadmap/:id" element={<RoadmapPage />} />
                <Route path="recommendations" element={<RecommendationsPage />} />
                <Route path="history" element={<HistoryPage />} />
              </>
            ) : (
              <>
                <Route index element={<RecruiterPage />} />
                <Route path="postings" element={<PostingsPage />} />
                <Route path="postings/:id" element={<PostingDetailPage />} />
                <Route path="evaluate" element={<EvaluationPage />} />
                <Route path="evaluations/:id" element={<EvaluationPage />} />
                <Route path="graph" element={<SkillGraphPage />} />
              </>
            )}
            <Route path="jobs" element={<JobsPage />} />
            <Route path="documents" element={<FilesPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
    </BrowserRouter>
  );
}
