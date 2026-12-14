import React from 'react';
import RecordsScreen from '../services/RecordsScreen';

// Keep legacy links working with the same authenticated list and details.
export default function HealthReportsScreen(props) {
  return <RecordsScreen {...props} route={{ ...props.route, params: { tab: 'reports' } }} />;
}
