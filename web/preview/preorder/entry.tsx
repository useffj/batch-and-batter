import React from 'react';
import { createRoot } from 'react-dom/client';
import { WeeklyPreview } from '../../src/components/preorder/weekly-preview';
import '../../src/components/preorder/weekly.css';
createRoot(document.getElementById('root')!).render(<WeeklyPreview />);
