import { useState } from 'react';
import { AstraDuoContext } from './features/sims4-comparison/AstraDuoDebug';
import './devLog';
import './dracoSetup';
import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import { Sims4Comparison } from './features/sims4-comparison/Sims4Comparison';

const root = document.getElementById('root')!;
function AstraDuoPage() {
  const [adapt, setAdapt] = useState(true);
  const [targets, setTargets] = useState(false);
  return (
    <AstraDuoContext.Provider value={{ adapt, targets }}>
      <Sims4Comparison duoPage autoPlay debugControls={<>
        <label className="form-check-label d-flex align-items-center gap-1">
          <input type="checkbox" className="form-check-input m-0" checked={adapt}
            onChange={event => setAdapt(event.target.checked)} /> Adapter les corps · Cuddle
        </label>
        <label className="form-check-label d-flex align-items-center gap-1">
          <input type="checkbox" className="form-check-input m-0" checked={targets}
            onChange={event => setTargets(event.target.checked)} /> Cibles des poignets · X bleu / Y rouge
        </label>
      </>} />
    </AstraDuoContext.Provider>
  );
}

createRoot(root).render(root.hasAttribute('data-astra')
  ? <AstraDuoPage />
  : <Sims4Comparison duoPage={root.hasAttribute('data-sims4-duos')} />);
