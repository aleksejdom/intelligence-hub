import { Link } from 'react-router-dom';
import { EmptyState, Button } from '../components/ui.jsx';
import { Compass } from 'lucide-react';
export default function NotFound() {
  return <EmptyState icon={Compass} title="Seite nicht gefunden" action={<Link to="/"><Button>Zur Übersicht</Button></Link>}>Diese Adresse existiert im Intelligence Hub nicht.</EmptyState>;
}
