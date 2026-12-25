#!/bin/bash

# Setup script for CVE Monitoring System
# This script prepares the environment for CVE monitoring in the forward-loop project

echo "Setting up CVE Monitoring System..."

# Create necessary directories
mkdir -p /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/data
mkdir -p /Users/softwarefactory/Documents/work/forward-loop/logs

# Set permissions on scripts
chmod +x /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/*.py

# Install required Python packages (if needed)
echo "Checking Python dependencies..."

# Create a requirements file for the monitoring system
cat > /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/requirements.txt << EOF
# CVE Monitoring Requirements
requests>=2.25.1
python-dateutil>=2.8.1
EOF

echo "CVE Monitoring system setup complete!"
echo ""
echo "To use the system:"
echo "1. Run daily scans with: python3 /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/scan.py"
echo "2. Start the dashboard server with: python3 /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/dashboard.py"
echo "3. Fix specific CVEs with: python3 /Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/fix_agent.py <CVE_ID>"
echo ""
echo "Note: The dashboard will be available at http://localhost:8080"