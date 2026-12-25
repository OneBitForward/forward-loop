#!/bin/bash

# Setup script for Daily CVE Scanning Cron Job
# This script sets up automatic daily CVE scanning

echo "Setting up daily CVE scanning cron job..."

# Get the path to the scan script
SCAN_SCRIPT="/Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/scan.py"

# Check if the scan script exists
if [ ! -f "$SCAN_SCRIPT" ]; then
    echo "Error: Scan script not found at $SCAN_SCRIPT"
    exit 1
fi

# Create cron entry for daily scanning at 2 AM
CRON_ENTRY="0 2 * * * python3 $SCAN_SCRIPT >> /Users/softwarefactory/Documents/work/forward-loop/logs/cve_scan_cron.log 2>&1"

# Add to crontab
(crontab -l 2>/dev/null; echo "$CRON_ENTRY") | crontab -

echo "Daily CVE scanning cron job set up successfully!"
echo "The system will scan for CVEs every day at 2:00 AM"
echo ""
echo "To view current cron jobs:"
echo "crontab -l"
echo ""
echo "To remove the cron job:"
echo "crontab -l | grep -v 'CVE_SCAN' | crontab -"