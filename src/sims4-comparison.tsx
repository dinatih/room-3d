import { useState } from 'react';
import { AstraMultiActorContext } from './features/sims4-comparison/AstraMultiActorDebug';
import './devLog';
import './dracoSetup';
import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import { Sims4Comparison } from './features/sims4-comparison/Sims4Comparison';

const root = document.getElementById('root')!;
function AstraMultiActorPage() {
  const [targets, setTargets] = useState(false);
  return (
    <AstraMultiActorContext.Provider value={{ targets }}>
      <Sims4Comparison multiActorPage autoPlay debugControls={<>
        <label className="form-check-label d-flex align-items-center gap-1">
          <input type="checkbox" className="form-check-input m-0" checked={targets}
            onChange={event => setTargets(event.target.checked)} /> Cibles des poignets · X bleu / Y rouge
        </label>
      </>} />
    </AstraMultiActorContext.Provider>
  );
}

createRoot(root).render(root.hasAttribute('data-astra')
  ? <AstraMultiActorPage />
  : <Sims4Comparison />);
