import { useCallback, useEffect, useState } from 'react';
import Dashboard from './Dashboard.jsx';
import SubmissionForm from './SubmissionForm.jsx';
import { loadHistory, saveScan } from './scanHistory.js';
import { getAcceptedFindings } from './scoring.js';

export default function App() {
  const [view, setView] = useState('submission');
  const [entryPage, setEntryPage] = useState('map');
  const [landingHistory, setLandingHistory] = useState(() => loadHistory());
  const [analysisResult, setAnalysisResult] = useState(null);
  const [selectedFindingId, setSelectedFindingId] = useState(null);
  const [fixedFindingIds, setFixedFindingIds] = useState(() => new Set());

  useEffect(() => {
    document.title = 'Obscura';
  }, []);

  // Keep the landing page's saved-scan count in sync after scans are added,
  // deleted, or cleared inside the dashboard.
  useEffect(() => {
    if (view === 'submission') setLandingHistory(loadHistory());
  }, [view]);

  const handleAnalysisComplete = useCallback((result) => {
    // Persist the completed scan locally (browser only) so the History page
    // can compare profiles and scores over time.
    saveScan(result);
    setLandingHistory(loadHistory());
    setEntryPage('map');
    setAnalysisResult(result);
    setSelectedFindingId(null);
    setFixedFindingIds(new Set());
    setView('dashboard');
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, []);

  const handleOpenSavedScan = useCallback((entry) => {
    if (!entry || !entry.result) return;
    setEntryPage('map');
    setAnalysisResult(entry.result);
    setSelectedFindingId(null);
    setFixedFindingIds(new Set());
    setView('dashboard');
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, []);

  const handleOpenPastScans = useCallback(() => {
    const saved = loadHistory().filter((entry) => entry?.result);
    setLandingHistory(saved);
    if (saved.length === 0) return;
    // Load the newest scan as the active result so the console shell has
    // context, then land directly on the Past scans page.
    setEntryPage('history');
    setAnalysisResult(saved[0].result);
    setSelectedFindingId(null);
    setFixedFindingIds(new Set());
    setView('dashboard');
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, []);

  const handleSelectFinding = useCallback((findingId) => {
    setSelectedFindingId(findingId);
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedFindingId(null);
  }, []);

  const handleToggleFixed = useCallback((findingId) => {
    if (!findingId) return;
    setFixedFindingIds((previous) => {
      const next = new Set(previous);
      if (next.has(findingId)) next.delete(findingId);
      else next.add(findingId);
      return next;
    });
  }, []);

  const handleToggleAllFixed = useCallback(() => {
    const accepted = getAcceptedFindings(analysisResult?.findings ?? []);
    if (accepted.length === 0) return;
    setFixedFindingIds((previous) => {
      const allFixed = accepted.every((finding) => previous.has(finding.id));
      if (allFixed) return new Set();
      return new Set(accepted.map((finding) => finding.id));
    });
  }, [analysisResult]);

  const handleNewAssessment = useCallback(() => {
    setView('submission');
    setEntryPage('map');
    setLandingHistory(loadHistory());
    setAnalysisResult(null);
    setSelectedFindingId(null);
    setFixedFindingIds(new Set());
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, []);

  if (view === 'submission' || !analysisResult) {
    return (
      <SubmissionForm
        onAnalysisComplete={handleAnalysisComplete}
        history={landingHistory}
        onOpenHistory={handleOpenPastScans}
      />
    );
  }

  return (
    <Dashboard
      analysisResult={analysisResult}
      initialPage={entryPage}
      selectedFindingId={selectedFindingId}
      onSelectFinding={handleSelectFinding}
      onClearSelection={handleClearSelection}
      fixedFindingIds={fixedFindingIds}
      onToggleFixed={handleToggleFixed}
      onToggleAllFixed={handleToggleAllFixed}
      onNewAssessment={handleNewAssessment}
      onOpenSavedScan={handleOpenSavedScan}
    />
  );
}
