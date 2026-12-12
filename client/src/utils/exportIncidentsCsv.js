/**
 * Builds a CSV document containing the requested visible incident fields.
 *
 * @param {Array<object>} items
 * @returns {string}
 */
export function buildIncidentsCsv(items) {
  const headers = [
    "endpoint",
    "method",
    "statusCode",
    "occurrenceCount",
    "status",
    "assignee",
    "testCaseRef",
    "lastSeenAt",
  ];

  function escapeCsvValue(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  }

  const rows = items.map((incident) => [
    incident.endpoint,
    incident.method,
    incident.statusCode,
    incident.occurrenceCount,
    incident.status,
    incident.assignedTo?.name || "",
    incident.testCaseRef || "",
    incident.lastSeenAt || "",
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvValue).join(","))
    .join("\r\n");
}
