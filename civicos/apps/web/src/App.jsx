import React, { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import Lenis from "lenis";
import AppLayout from "@/src/layouts/AppLayout";
import AuthLayout from "@/app/(auth)/layout";
import { withAsyncPage } from "@/src/compat/withAsyncPage";

// Public Landing
import Landing from "@/app/page";

// Auth Pages
import LoginPage from "@/app/(auth)/login/page";
import RegisterPage from "@/app/(auth)/register/page";
import JoinPage from "@/app/(auth)/join/page";
import AcceptInvitationPage from "@/app/auth/accept/page";

// App routes wrapped with async adapter
import DashboardPageRaw from "@/app/(app)/dashboard/page";
import MapPageRaw from "@/app/(app)/map/page";
import WaterPageRaw from "@/app/(app)/water/page";
import WaterNetworkPageRaw from "@/app/(app)/water/network/page";
import WastePageRaw from "@/app/(app)/waste/page";
import WasteOperationsPageRaw from "@/app/(app)/waste/operations/page";
import TrafficPageRaw from "@/app/(app)/traffic/page";
import ComplaintsPageRaw from "@/app/(app)/complaints/page";
import ComplaintDetailPageRaw from "@/app/(app)/complaints/[id]/page";
import NewComplaintPageRaw from "@/app/(app)/complaints/new/page";
import TasksPageRaw from "@/app/(app)/tasks/page";
import TaskDetailPageRaw from "@/app/(app)/tasks/[id]/page";
import AssistantPageRaw from "@/app/(app)/assistant/page";
import DocumentsPageRaw from "@/app/(app)/assistant/documents/page";
import InsightsPageRaw from "@/app/(app)/insights/page";
import AnalyticsPageRaw from "@/app/(app)/analytics/page";
import SettingsPageRaw from "@/app/(app)/settings/page";
import AdminPageRaw from "@/app/(app)/admin/page";
import EmployeePortalRaw from "@/app/(app)/employee/page";
import EmployeesPageRaw from "@/app/(app)/employees/page";
import WorkPageRaw from "@/app/(app)/work/page";
import AccountPageRaw from "@/app/(app)/account/page";

const DashboardPage = withAsyncPage(DashboardPageRaw);
const MapPage = withAsyncPage(MapPageRaw);
const WaterPage = withAsyncPage(WaterPageRaw);
const WaterNetworkPage = withAsyncPage(WaterNetworkPageRaw);
const WastePage = withAsyncPage(WastePageRaw);
const WasteOperationsPage = withAsyncPage(WasteOperationsPageRaw);
const TrafficPage = withAsyncPage(TrafficPageRaw);
const ComplaintsPage = withAsyncPage(ComplaintsPageRaw);
const ComplaintDetailPage = withAsyncPage(ComplaintDetailPageRaw);
const NewComplaintPage = withAsyncPage(NewComplaintPageRaw);
const TasksPage = withAsyncPage(TasksPageRaw);
const TaskDetailPage = withAsyncPage(TaskDetailPageRaw);
const AssistantPage = withAsyncPage(AssistantPageRaw);
const DocumentsPage = withAsyncPage(DocumentsPageRaw);
const InsightsPage = withAsyncPage(InsightsPageRaw);
const AnalyticsPage = withAsyncPage(AnalyticsPageRaw);
const SettingsPage = withAsyncPage(SettingsPageRaw);
const AdminPage = withAsyncPage(AdminPageRaw);
const EmployeePortal = withAsyncPage(EmployeePortalRaw);
const EmployeesPage = withAsyncPage(EmployeesPageRaw);
const WorkPage = withAsyncPage(WorkPageRaw);
const AccountPage = withAsyncPage(AccountPageRaw);

export default function App() {
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 2,
    });

    let rafId;
    function raf(time) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }

    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  return (
    <Routes>
      {/* Public Landing */}
      <Route path="/" element={<Landing />} />

      {/* Auth Pages */}
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/join" element={<JoinPage />} />
      </Route>

      {/* Invitation links from Settings -> Team land here */}
      <Route path="/auth/accept" element={<AcceptInvitationPage />} />

      {/* Authenticated Dashboard & Operations Workspace */}
      <Route element={<AppLayout />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/map" element={<MapPage />} />
        <Route path="/water" element={<WaterPage />} />
        <Route path="/water/network" element={<WaterNetworkPage />} />
        <Route path="/waste" element={<WastePage />} />
        <Route path="/waste/operations" element={<WasteOperationsPage />} />
        <Route path="/traffic" element={<TrafficPage />} />
        <Route path="/complaints" element={<ComplaintsPage />} />
        <Route path="/complaints/new" element={<NewComplaintPage />} />
        <Route path="/complaints/:id" element={<ComplaintDetailPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/tasks/:id" element={<TaskDetailPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/assistant/documents" element={<DocumentsPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/employee" element={<EmployeePortal />} />
        <Route path="/employees" element={<EmployeesPage />} />
        <Route path="/work" element={<WorkPage />} />
        <Route path="/account" element={<AccountPage />} />
      </Route>

      {/* Catch-all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
