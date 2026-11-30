// The one screen: export the last seven days of Health Connect data and hand
// the file to the share sheet (read-health-connect-on-the-device design
// decision 3). Nothing is sent over the network.
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';

import { healthConnectClient } from './src/health-connect/client';
import {
  exportHealthConnect,
  HealthConnectUnavailable,
  RECORD_TYPES,
  type ExportDocument,
} from './src/health-connect/export';

const describe = (document: ExportDocument): string[] =>
  RECORD_TYPES.map((type) => {
    const outcome = document.types[type];
    const detail =
      outcome.status === 'read'
        ? `${outcome.records.length} records`
        : outcome.status === 'failed'
          ? `failed: ${outcome.message}`
          : 'denied';
    const totals =
      outcome.dailyTotals === undefined
        ? ''
        : outcome.dailyTotals.status === 'read'
          ? `, ${outcome.dailyTotals.totals.length} daily totals`
          : `, daily totals failed: ${outcome.dailyTotals.message}`;
    return `${type}: ${detail}${totals}`;
  });

const share = async (document: ExportDocument): Promise<void> => {
  const name = `basis-health-connect-${document.exportedAt.replace(/[:.]/g, '-')}.json`;
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(JSON.stringify(document, null, 2));
  await shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Basis Health Connect export',
  });
};

export default function App() {
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<string[]>([]);

  const onExport = async () => {
    setBusy(true);
    setLines(['Reading Health Connect…']);
    try {
      const document = await exportHealthConnect({
        client: healthConnectClient,
        now: new Date(),
      });
      setLines(describe(document));
      await share(document);
    } catch (error) {
      setLines([
        error instanceof HealthConnectUnavailable
          ? 'Health Connect is not available on this device.'
          : `Export failed: ${error instanceof Error ? error.message : String(error)}`,
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Basis: Health Connect export</Text>
      <Button
        title={busy ? 'Exporting…' : 'Export the last 7 days'}
        onPress={onExport}
        disabled={busy}
      />
      <ScrollView style={styles.status}>
        {lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, paddingTop: 64, gap: 16 },
  title: { fontSize: 20, fontWeight: '600' },
  status: { flex: 1 },
});
