import { BookOpen } from 'lucide-react'
import { thisComputer } from '../../lib/platform'
import { product } from '../../lib/product'
import { IntegrationsSettings } from '../Integrations'
import { Card, Row, SettingsPage } from './kit'

export function IntegrationsPage() {
  return (
    <SettingsPage title="Integrations">
      <Card>
        <Row
          setting="notion"
          icon={<BookOpen size={16} />}
          description={`Save notes to a Notion database: the open tab of a note goes to its own page, and saving again updates it. The sign-in token is encrypted on ${thisComputer}; to take ${product.name}’s access away completely, remove it in Notion → Settings → Connections.`}
          below={<IntegrationsSettings />}
        />
      </Card>
    </SettingsPage>
  )
}
