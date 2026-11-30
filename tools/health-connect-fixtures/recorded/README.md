# Recorded Health Connect fixtures

`reference-device.json` is a scrubbed excerpt of one export from the reference device (a Samsung Galaxy A36 with a Samsung watch), read through `react-native-health-connect` 4.1.3 by `apps/mobile` on 2026-11-30, over the seven days before it (`read-health-connect-on-the-device`). ADR-0001's "Device read findings" describe what the export held.

It was made with:

```bash
node tools/health-connect-fixtures/src/scrub.ts <export> tools/health-connect-fixtures/recorded/reference-device.json --count 30
```

- **Count:** the first 30 records of each type, in the export's order, and every daily step total. Thirty is the smallest count whose excerpt carries both a Samsung Health whole-day step record and multi-sample heart-rate records.
- **Dates:** shifted by whole days into the week of Monday 2026-01-05, each offset and local time of day kept.
- **Identifiers:** record ids are synthetic (`<type>-<n>`). Client record ids, device manufacturers and models are removed, and the per-device hash of Health Connect's own step counter is replaced with `device`. Free text and location are dropped.

The raw export never enters this repository (`reach-the-calibration-period` decision 5).
