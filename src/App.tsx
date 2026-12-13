import React, { useState } from 'react';
import { SchoolDataProvider, useSchoolData } from './context/SchoolDataContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout, type NavSection } from './components/Layout';
import { ToastContainer } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { StudentsPage } from './pages/StudentsPage';
import { FeeStructurePage } from './pages/FeeStructurePage';
import { FeeCollectionPage } from './pages/FeeCollectionPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { PendingFeesPage } from './pages/PendingFeesPage';
import { ReportsPage } from './pages/ReportsPage';
import { BackupsPage } from './pages/BackupsPage';
import { SettingsPage } from './pages/SettingsPage';

const AppShell: React.FC = () => {
  const { authReady, isAuthorizedAdmin } = useSchoolData();
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [collectStudentId, setCollectStudentId] = useState<string | null>(null);
  const [focusedReceiptId, setFocusedReceiptId] = useState<string | null>(null);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#0F2544] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Initializing ScholarLedger...</p>
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return <LoginPage />;
  }

  const handleOpenStudentProfile = (studentId: string) => {
    setSelectedStudentId(studentId);
    setActiveNav('students');
  };

  const handleCollectFeeForStudent = (studentId: string) => {
    setCollectStudentId(studentId);
    setActiveNav('collect-fee');
  };

  const handleOpenReceiptPrint = (receiptId: string) => {
    setFocusedReceiptId(receiptId);
    setActiveNav('receipts');
  };

  return (
    <>
      <Layout
        activeNav={activeNav}
        onNavigate={(nav) => {
          if (nav !== 'students') setSelectedStudentId(null);
          setActiveNav(nav);
        }}
        onSelectStudentProfile={handleOpenStudentProfile}
      >
        {activeNav === 'dashboard' && (
          <DashboardPage
            onNavigate={setActiveNav}
            onOpenStudentProfile={handleOpenStudentProfile}
            onOpenReceiptPrint={handleOpenReceiptPrint}
          />
        )}
        {activeNav === 'students' && (
          <StudentsPage
            selectedStudentId={selectedStudentId}
            onClearSelectedStudent={() => setSelectedStudentId(null)}
            onSelectStudent={setSelectedStudentId}
            onCollectFeeForStudent={handleCollectFeeForStudent}
            onReprintReceipt={handleOpenReceiptPrint}
          />
        )}
        {activeNav === 'fee-structure' && <FeeStructurePage />}
        {activeNav === 'collect-fee' && (
          <FeeCollectionPage
            preselectedStudentId={collectStudentId}
            onClearPreselected={() => setCollectStudentId(null)}
            onOpenReceiptPrint={handleOpenReceiptPrint}
          />
        )}
        {activeNav === 'receipts' && (
          <ReceiptsPage
            focusedReceiptId={focusedReceiptId}
            onClearFocusedReceipt={() => setFocusedReceiptId(null)}
          />
        )}
        {activeNav === 'pending-fees' && (
          <PendingFeesPage
            onCollectFeeForStudent={handleCollectFeeForStudent}
            onOpenStudentProfile={handleOpenStudentProfile}
          />
        )}
        {activeNav === 'reports' && <ReportsPage />}
        {activeNav === 'backups' && <BackupsPage />}
        {activeNav === 'settings' && <SettingsPage />}
      </Layout>
      <ToastContainer />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <SchoolDataProvider>
        <AppShell />
      </SchoolDataProvider>
    </ErrorBoundary>
  );
}
