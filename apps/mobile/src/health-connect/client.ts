// The client port over react-native-health-connect 4.1.3
// (read-health-connect-on-the-device design decision 3). Period aggregation
// converts the instants it is given to local date-times in the device's zone,
// so the daily totals' range is passed as instants.
import {
  aggregateGroupByPeriod,
  getSdkStatus,
  initialize,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';

import type { HealthConnectClient, ReadPermission } from './export';

// Kept equal to the version in package.json.
const LIBRARY_VERSION = '4.1.3';

export const healthConnectClient: HealthConnectClient = {
  libraryVersion: LIBRARY_VERSION,

  async isAvailable() {
    if ((await getSdkStatus()) !== SdkAvailabilityStatus.SDK_AVAILABLE) {
      return false;
    }
    return initialize();
  },

  async requestRead(permissions) {
    const granted = await requestPermission(permissions);
    return granted.filter(
      (permission): permission is ReadPermission =>
        'accessType' in permission && permission.accessType === 'read',
    );
  },

  async readPage(recordType, { startTime, endTime, pageToken }) {
    const page = await readRecords(recordType, {
      timeRangeFilter: {
        operator: 'between',
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
      },
      ...(pageToken ? { pageToken } : {}),
    });
    return {
      records: page.records,
      ...(page.pageToken ? { pageToken: page.pageToken } : {}),
    };
  },

  async aggregateStepsPerDay({ startTime, endTime }) {
    return aggregateGroupByPeriod({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
      },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
  },
};
