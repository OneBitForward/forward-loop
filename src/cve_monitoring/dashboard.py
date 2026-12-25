#!/usr/bin/env python3
"""
CVE Dashboard Server for Forward Loop Project
This script serves a web dashboard to display CVE information.
"""

import json
import os
import sys
from datetime import datetime
import logging
from http.server import HTTPServer, BaseHTTPRequestHandler
import urllib.parse

# Set up logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('/Users/softwarefactory/Documents/work/forward-loop/logs/cve_dashboard.log'),
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger(__name__)

class CVEHandler(BaseHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        self.data_dir = "/Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/data"
        os.makedirs(self.data_dir, exist_ok=True)
        super().__init__(*args, **kwargs)

    def load_cve_data(self):
        """Load CVE data from file"""
        cve_file = os.path.join(self.data_dir, "cves.json")
        try:
            if os.path.exists(cve_file):
                with open(cve_file, "r") as f:
                    return json.load(f)
            else:
                return {"cves": [], "last_scan": None}
        except Exception as e:
            logger.error(f"Error loading CVE data: {e}")
            return {"cves": [], "last_scan": None}

    def load_ignore_list(self):
        """Load ignore list from file"""
        ignore_file = os.path.join(self.data_dir, "ignore_list.json")
        try:
            if os.path.exists(ignore_file):
                with open(ignore_file, "r") as f:
                    return json.load(f)
            else:
                return []
        except Exception as e:
            logger.error(f"Error loading ignore list: {e}")
            return []

    def do_GET(self):
        """Handle GET requests"""
        if self.path == "/":
            self.serve_dashboard()
        elif self.path == "/api/cves":
            self.serve_cve_data()
        elif self.path == "/api/ignore":
            self.handle_ignore_request()
        else:
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Page not found")

    def serve_dashboard(self):
        """Serve the main dashboard page"""
        # Simple HTML dashboard
        html = """
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>CVE Dashboard - Forward Loop</title>
    <style>
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            line-height: 1.6;
            color: #333;
            max-width: 1200px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f4f4f4;
        }

        header {
            background-color: #2c3e50;
            color: white;
            padding: 1rem;
            border-radius: 8px;
            margin-bottom: 20px;
            box-shadow: 0 2px 5px rgba(0,0,0,0.1);
        }

        h1 {
            font-size: 1.8rem;
            margin-bottom: 10px;
        }

        .controls {
            display: flex;
            gap: 10px;
            align-items: center;
            flex-wrap: wrap;
        }

        button {
            background-color: #3498db;
            color: white;
            border: none;
            padding: 10px 15px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 0.9rem;
            transition: background-color 0.3s;
        }

        button:hover {
            background-color: #2980b9;
        }

        .stats {
            display: flex;
            gap: 15px;
            margin: 20px 0;
            flex-wrap: wrap;
        }

        .stat-card {
            background-color: white;
            padding: 15px;
            border-radius: 8px;
            box-shadow: 0 2px 5px rgba(0,0,0,0.1);
            text-align: center;
            flex: 1;
            min-width: 120px;
        }

        .stat-card h3 {
            font-size: 1rem;
            margin-bottom: 5px;
            color: #7f8c8d;
        }

        .stat-card p {
            font-size: 1.5rem;
            font-weight: bold;
            color: #2c3e50;
        }

        .cve-list {
            background-color: white;
            border-radius: 8px;
            padding: 20px;
            box-shadow: 0 2px 5px rgba(0,0,0,0.1);
            margin: 20px 0;
        }

        .cve-list h2 {
            margin-bottom: 20px;
            color: #2c3e50;
        }

        .cve-item {
            border: 1px solid #ddd;
            border-radius: 8px;
            padding: 15px;
            background-color: #fafafa;
            margin-bottom: 15px;
            transition: box-shadow 0.3s;
        }

        .cve-item:hover {
            box-shadow: 0 4px 8px rgba(0,0,0,0.1);
        }

        .cve-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
        }

        .cve-title {
            font-size: 1.2rem;
            font-weight: bold;
            color: #2c3e50;
        }

        .cve-severity {
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 0.8rem;
            font-weight: bold;
        }

        .severity-high {
            background-color: #e74c3c;
            color: white;
        }

        .severity-medium {
            background-color: #f39c12;
            color: white;
        }

        .severity-low {
            background-color: #3498db;
            color: white;
        }

        .cve-details {
            margin-bottom: 15px;
            font-size: 0.9rem;
            line-height: 1.4;
        }

        .cve-actions {
            display: flex;
            gap: 10px;
            flex-wrap: wrap;
        }

        .action-btn {
            padding: 6px 12px;
            font-size: 0.85rem;
        }

        .status-badge {
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 0.8rem;
            font-weight: bold;
        }

        .status-active {
            background-color: #3498db;
            color: white;
        }

        .status-ignored {
            background-color: #95a5a6;
            color: white;
        }

        .status-fixed {
            background-color: #27ae60;
            color: white;
        }

        .ignore-form {
            margin-top: 10px;
            display: none;
        }

        .ignore-form input {
            padding: 5px;
            margin-right: 5px;
            border: 1px solid #ddd;
            border-radius: 4px;
        }
    </style>
</head>
<body>
    <header>
        <h1>CVE Dashboard - Forward Loop Project</h1>
        <div class="controls">
            <button onclick="refreshData()">Refresh CVEs</button>
            <button onclick="scanNow()">Scan for New CVEs</button>
            <span id="last-update">Last updated: --</span>
        </div>
    </header>

    <main>
        <section class="stats" id="stats">
            <!-- Stats will be populated here -->
        </section>

        <section class="cve-list">
            <h2>Current CVEs</h2>
            <div id="cve-items">
                <!-- CVE items will be populated here -->
            </div>
        </section>
    </main>

    <script>
        // Load data when page loads
        window.onload = function() {
            loadData();
        };

        function loadData() {
            fetch('/api/cves')
                .then(response => response.json())
                .then(data => {
                    updateStats(data);
                    updateCVEList(data.cves);
                    document.getElementById('last-update').textContent = 'Last updated: ' + new Date().toLocaleString();
                })
                .catch(error => {
                    console.error('Error loading data:', error);
                    alert('Error loading CVE data');
                });
        }

        function refreshData() {
            loadData();
        }

        function scanNow() {
            fetch('/api/scan', { method: 'POST' })
                .then(response => response.json())
                .then(data => {
                    alert(`Scan complete. Found ${data.count} new vulnerabilities.`);
                    loadData();
                })
                .catch(error => {
                    console.error('Error scanning:', error);
                    alert('Error during scan');
                });
        }

        function updateStats(data) {
            const statsDiv = document.getElementById('stats');
            statsDiv.innerHTML = `
                <div class="stat-card">
                    <h3>Total CVEs</h3>
                    <p>${data.cves.length}</p>
                </div>
                <div class="stat-card">
                    <h3>Active Issues</h3>
                    <p>${data.active_count}</p>
                </div>
                <div class="stat-card">
                    <h3>Ignored</h3>
                    <p>${data.ignored_count}</p>
                </div>
            `;
        }

        function updateCVEList(cves) {
            const cveItemsDiv = document.getElementById('cve-items');

            if (cves.length === 0) {
                cveItemsDiv.innerHTML = '<p>No CVEs found.</p>';
                return;
            }

            let html = '';
            cves.forEach(cve => {
                const severityClass = `severity-${cve.severity || 'unknown'}`;
                const statusClass = `status-${cve.status || 'active'}`;

                html += `
                    <div class="cve-item">
                        <div class="cve-header">
                            <div class="cve-title">${cve.title}</div>
                            <div>
                                <span class="cve-severity ${severityClass}">${cve.severity || 'unknown'}</span>
                                <span class="status-badge ${statusClass}">${cve.status || 'active'}</span>
                            </div>
                        </div>
                        <div class="cve-details">
                            <p><strong>Package:</strong> ${cve.package || 'Unknown'}</p>
                            <p><strong>Version:</strong> ${cve.version || 'Unknown'}</p>
                            <p><strong>Vulnerable Versions:</strong> ${cve.vulnerable_versions || 'Unknown'}</p>
                            ${cve.url ? `<p><a href="${cve.url}" target="_blank">More Info</a></p>` : ''}
                            ${cve.recommendation ? `<p><strong>Recommendation:</strong> ${cve.recommendation}</p>` : ''}
                            ${cve.ignore_reason ? `<p><strong>Ignored Reason:</strong> ${cve.ignore_reason}</p>` : ''}
                        </div>
                        <div class="cve-actions">
                            ${!cve.ignored ?
                                `<button class="action-btn ignore-btn" onclick="ignoreCVE('${cve.id}')">Ignore</button>` :
                                `<button class="action-btn" onclick="unignoreCVE('${cve.id}')">Unignore</button>`
                            }
                            <button class="action-btn fix-btn" onclick="fixCVE('${cve.id}')">Fix</button>
                        </div>
                        ${!cve.ignored ? `
                            <div class="ignore-form" id="ignore-form-${cve.id}">
                                <input type="text" id="reason-${cve.id}" placeholder="Reason for ignoring...">
                                <button onclick="submitIgnore('${cve.id}')">Submit</button>
                            </div>
                        ` : ''}
                    </div>
                `;
            });

            cveItemsDiv.innerHTML = html;
        }

        function ignoreCVE(cveId) {
            const form = document.getElementById('ignore-form-' + cveId);
            if (form.style.display === 'none') {
                form.style.display = 'block';
            } else {
                form.style.display = 'none';
            }
        }

        function submitIgnore(cveId) {
            const reasonInput = document.getElementById('reason-' + cveId);
            const reason = reasonInput.value;

            fetch('/api/ignore', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    id: cveId,
                    reason: reason
                })
            })
            .then(response => response.json())
            .then(data => {
                alert('CVE ignored successfully');
                loadData(); // Refresh the data
            })
            .catch(error => {
                console.error('Error ignoring CVE:', error);
                alert('Error ignoring CVE');
            });
        }

        function unignoreCVE(cveId) {
            fetch('/api/unignore', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    id: cveId
                })
            })
            .then(response => response.json())
            .then(data => {
                alert('CVE unignored successfully');
                loadData(); // Refresh the data
            })
            .catch(error => {
                console.error('Error unignoring CVE:', error);
                alert('Error unignoring CVE');
            });
        }

        function fixCVE(cveId) {
            // In a real implementation, this would trigger the fix agent
            alert(`Fixing CVE ${cveId}... (This is a placeholder for actual fix functionality)`);

            fetch('/api/fix', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    id: cveId
                })
            })
            .then(response => response.json())
            .then(data => {
                alert(`Fix attempt for CVE ${cveId}: ${data.message}`);
                loadData(); // Refresh the data
            })
            .catch(error => {
                console.error('Error fixing CVE:', error);
                alert('Error fixing CVE');
            });
        }
    </script>
</body>
</html>
        """

        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        self.wfile.write(html.encode())

    def serve_cve_data(self):
        """Serve CVE data as JSON"""
        try:
            data = self.load_cve_data()

            # Calculate stats
            active_count = len([c for c in data["cves"] if not c.get("ignored", False)])
            ignored_count = len([c for c in data["cves"] if c.get("ignored", False)])

            response_data = {
                "cves": data["cves"],
                "active_count": active_count,
                "ignored_count": ignored_count,
                "last_scan": data["last_scan"]
            }

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode())

        except Exception as e:
            logger.error(f"Error serving CVE data: {e}")
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"Internal server error")

    def handle_ignore_request(self):
        """Handle ignore/unignore requests"""
        try:
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data.decode('utf-8'))

            cve_id = data.get("id")
            reason = data.get("reason", "")

            # For now, we'll just update the ignore list
            ignore_list = self.load_ignore_list()

            if cve_id in ignore_list:
                # Already ignored, remove from list (unignore)
                ignore_list.remove(cve_id)
                status = "unignored"
            else:
                # Add to ignore list
                ignore_list.append(cve_id)
                status = "ignored"

            # Save updated ignore list
            ignore_file = os.path.join(self.data_dir, "ignore_list.json")
            with open(ignore_file, "w") as f:
                json.dump(ignore_list, f)

            response_data = {
                "status": status,
                "message": f"CVE {cve_id} {status}"
            }

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode())

        except Exception as e:
            logger.error(f"Error handling ignore request: {e}")
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"Internal server error")

    def do_POST(self):
        """Handle POST requests"""
        if self.path == "/api/scan":
            self.handle_scan_request()
        elif self.path == "/api/ignore":
            self.handle_ignore_request()
        elif self.path == "/api/unignore":
            self.handle_unignore_request()
        elif self.path == "/api/fix":
            self.handle_fix_request()
        else:
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Endpoint not found")

    def handle_scan_request(self):
        """Handle scan request"""
        try:
            # Import and run the scanner
            sys.path.append("/Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring")
            from scan import CVEScanner

            scanner = CVEScanner()
            count = scanner.scan()

            response_data = {
                "status": "success",
                "count": count or 0,
                "message": f"Scan completed. Found {count or 0} new vulnerabilities."
            }

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode())

        except Exception as e:
            logger.error(f"Error handling scan request: {e}")
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"Internal server error")

    def handle_unignore_request(self):
        """Handle unignore request"""
        try:
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data.decode('utf-8'))

            cve_id = data.get("id")

            # Remove from ignore list
            ignore_list = self.load_ignore_list()

            if cve_id in ignore_list:
                ignore_list.remove(cve_id)

                # Save updated ignore list
                ignore_file = os.path.join(self.data_dir, "ignore_list.json")
                with open(ignore_file, "w") as f:
                    json.dump(ignore_list, f)

            response_data = {
                "status": "success",
                "message": f"CVE {cve_id} unignored"
            }

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode())

        except Exception as e:
            logger.error(f"Error handling unignore request: {e}")
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"Internal server error")

    def handle_fix_request(self):
        """Handle fix request"""
        try:
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data.decode('utf-8'))

            cve_id = data.get("id")

            # This would trigger the actual fix agent in a real implementation
            response_data = {
                "status": "success",
                "message": f"Fix attempt initiated for CVE {cve_id} (placeholder)",
                "cve_id": cve_id
            }

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode())

        except Exception as e:
            logger.error(f"Error handling fix request: {e}")
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"Internal server error")

def main():
    """Main function to start the dashboard server"""
    try:
        # Create data directory if it doesn't exist
        data_dir = "/Users/softwarefactory/Documents/work/forward-loop/src/cve_monitoring/data"
        os.makedirs(data_dir, exist_ok=True)

        logger.info("Starting CVE Dashboard server...")
        server = HTTPServer(('localhost', 8080), CVEHandler)
        logger.info("CVE Dashboard server started on http://localhost:8080")
        print("CVE Dashboard is running on http://localhost:8080")
        print("Press Ctrl+C to stop the server")

        try:
            server.serve_forever()
        except KeyboardInterrupt:
            logger.info("Server stopped by user")
            print("\nServer stopped.")

    except Exception as e:
        logger.error(f"Error starting dashboard server: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()