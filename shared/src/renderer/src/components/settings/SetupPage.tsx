import { ListChecks } from 'lucide-react'
import { product } from '../../lib/product'
import { useStore } from '../../lib/store'
import { SetupChecklist } from '../Setup'
import { Button } from '../ui'
import { Card, Row, SettingsPage } from './kit'

export function SetupPage() {
  const openSetup = useStore((s) => s.openSetup)
  return (
    <SettingsPage title="Setup">
      <Card>
        <Row
          setting="setup-status"
          icon={<ListChecks size={16} />}
          description={`What ${product.name} needs to take notes. It is checked at every launch; when something stops working, a card appears in the sidebar.`}
          below={<SetupChecklist />}
        >
          <Button variant="outline" size="sm" onClick={() => openSetup('permissions')}>
            Run setup again
          </Button>
        </Row>
      </Card>
    </SettingsPage>
  )
}
