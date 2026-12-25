#!/usr/bin/env python3
"""
CVE Scan Script for Forward Loop Project
This script scans the project for vulnerabilities and updates the CVE database.
"""

import subprocess
import json
import os
import sys
from datetime import datetime
import logging

# Set up logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('/Users/softwarefactory/Documents/work/forward-loop/logs/cve_scan.log'),
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger(__name__)

class CVEScanner:
    def __init__(self, project_dir="/Users/softwarefactory/Documents/work/forward-loop"):
        self.project_dir = project_dir
        self.data_dir = os.path.join(project_dir, "src", "cve_monitoring", "data")
        self.cve_file = os.path.join(self.data_dir, "cves.json")
        self.ignore_file = os.path.join(self.data_dir, "ignore_list.json")

        # Create data directory if it doesn't exist
        os.makedirs(self.data_dir, exist_ok=True)

    def run_npm_audit(self):
        """Run npm audit to check for vulnerabilities"""
        try:
            logger.info("Running npm audit...")

            result = subprocess.run(
                ["npm", "audit", "--json"],
                cwd=self.project_dir,
                capture_output=True,
                text=True,
                timeout=300  # 5 minute timeout
            )

            if result.returncode in [0, 1]:  # npm audit returns 1 when vulnerabilities are found
                return json.loads(result.stdout)
            else:
                logger.error(f"npm audit failed with return code {result.returncode}")
                logger.error(result.stderr)
                return None

        except subprocess.TimeoutExpired:
            logger.error("npm audit timed out")
            return None
        except Exception as e:
            logger.error(f"Error running npm audit: {e}")
            return None

    def run_yarn_audit(self):
        """Run yarn audit to check for vulnerabilities"""
        try:
            logger.info("Running yarn audit...")

            result = subprocess.run(
                ["yarn", "audit", "--json"],
                cwd=self.project_dir,
                capture_output=True,
                text=True,
                timeout=300
            )

            if result.returncode in [0, 1]:  # yarn audit returns 1 when vulnerabilities are found
                return json.loads(result.stdout)
            else:
                logger.error(f"yarn audit failed with return code {result.returncode}")
                logger.error(result.stderr)
                return None

        except subprocess.TimeoutExpired:
            logger.error("yarn audit timed out")
            return None
        except Exception as e:
            logger.error(f"Error running yarn audit: {e}")
            return None

    def get_package_info(self):
        """Get package information from package.json"""
        try:
            with open(os.path.join(self.project_dir, "package.json"), "r") as f:
                return json.load(f)
        except Exception as e:
            logger.error(f"Error reading package.json: {e}")
            return {}

    def load_ignore_list(self):
        """Load the list of ignored CVEs"""
        try:
            if os.path.exists(self.ignore_file):
                with open(self.ignore_file, "r") as f:
                    return json.load(f)
            else:
                return []
        except Exception as e:
            logger.error(f"Error loading ignore list: {e}")
            return []

    def save_ignore_list(self, ignore_list):
        """Save the list of ignored CVEs"""
        try:
            with open(self.ignore_file, "w") as f:
                json.dump(ignore_list, f, indent=2)
        except Exception as e:
            logger.error(f"Error saving ignore list: {e}")

    def process_vulnerabilities(self, audit_result):
        """Process the vulnerability results from npm/yarn audit"""
        if not audit_result:
            return []

        vulnerabilities = []

        # Process direct dependencies
        if "vulnerabilities" in audit_result:
            for pkg_name, vuln_info in audit_result["vulnerabilities"].items():
                if vuln_info.get("vulnerableVersions"):
                    vulnerability = {
                        "id": f"VULN-{len(vulnerabilities) + 1}",
                        "package": pkg_name,
                        "version": vuln_info.get("version", "unknown"),
                        "vulnerable_versions": vuln_info.get("vulnerableVersions"),
                        "severity": vuln_info.get("severity", "unknown"),
                        "title": vuln_info.get("title", "Unknown vulnerability"),
                        "url": vuln_info.get("url", ""),
                        "recommendation": vuln_info.get("recommendation", ""),
                        "ignored": False,
                        "ignore_reason": "",
                        "timestamp": datetime.now().isoformat(),
                        "status": "active"
                    }
                    vulnerabilities.append(vulnerability)

        # Process the audit result more comprehensively
        if "metadata" in audit_result and "vulnerabilities" in audit_result["metadata"]:
            total_vulns = audit_result["metadata"]["vulnerabilities"]

            # Process each vulnerability found
            for vuln_type, vuln_data in total_vulns.items():
                if isinstance(vuln_data, dict):
                    for pkg_name, details in vuln_data.items():
                        vulnerability = {
                            "id": f"{vuln_type.upper()}-{pkg_name.replace('/', '-').replace('@', '')}",
                            "package": pkg_name,
                            "severity": vuln_type,
                            "version": details.get("version", "unknown"),
                            "vulnerable_versions": details.get("vulnerableVersions", "unknown"),
                            "title": details.get("title", f"Vulnerability in {pkg_name}"),
                            "url": details.get("url", ""),
                            "recommendation": details.get("recommendation", ""),
                            "ignored": False,
                            "ignore_reason": "",
                            "timestamp": datetime.now().isoformat(),
                            "status": "active"
                        }
                        vulnerabilities.append(vulnerability)

        return vulnerabilities

    def load_existing_cves(self):
        """Load existing CVE data"""
        try:
            if os.path.exists(self.cve_file):
                with open(self.cve_file, "r") as f:
                    return json.load(f)
            else:
                return {"cves": [], "last_scan": None}
        except Exception as e:
            logger.error(f"Error loading existing CVE data: {e}")
            return {"cves": [], "last_scan": None}

    def save_cve_data(self, cve_data):
        """Save CVE data to file"""
        try:
            cve_data["last_scan"] = datetime.now().isoformat()

            with open(self.cve_file, "w") as f:
                json.dump(cve_data, f, indent=2)

            logger.info(f"Saved {len(cve_data['cves'])} CVEs to database")
        except Exception as e:
            logger.error(f"Error saving CVE data: {e}")

    def ignore_cve(self, cve_id, reason=""):
        """Mark a CVE as ignored"""
        try:
            # Load existing data
            data = self.load_existing_cves()

            # Find and update the CVE
            for cve in data["cves"]:
                if cve.get("id") == cve_id:
                    cve["ignored"] = True
                    cve["ignore_reason"] = reason
                    cve["status"] = "ignored"
                    break

            # Save updated data
            self.save_cve_data(data)
            logger.info(f"Marked CVE {cve_id} as ignored")

        except Exception as e:
            logger.error(f"Error ignoring CVE {cve_id}: {e}")

    def scan(self):
        """Run the full CVE scan"""
        logger.info("Starting CVE scan...")

        # Check for package manager
        package_manager = "npm"
        if os.path.exists(os.path.join(self.project_dir, "yarn.lock")):
            package_manager = "yarn"

        logger.info(f"Detected package manager: {package_manager}")

        # Run audit
        if package_manager == "yarn":
            audit_result = self.run_yarn_audit()
        else:
            audit_result = self.run_npm_audit()

        if not audit_result:
            logger.warning("No audit results returned")
            return

        # Process vulnerabilities
        vulnerabilities = self.process_vulnerabilities(audit_result)

        # Load existing data
        existing_data = self.load_existing_cves()

        # Merge new findings with existing ones
        all_cves = existing_data["cves"]

        # Add new CVEs to the list (don't replace existing ones)
        for new_cve in vulnerabilities:
            exists = any(cve.get("id") == new_cve.get("id") for cve in all_cves)
            if not exists:
                all_cves.append(new_cve)

        # Load and apply ignore list
        ignore_list = self.load_ignore_list()
        for cve in all_cves:
            if cve.get("id") in ignore_list:
                cve["ignored"] = True
                cve["status"] = "ignored"

        # Save updated data
        new_data = {
            "cves": all_cves,
            "last_scan": datetime.now().isoformat()
        }

        self.save_cve_data(new_data)

        logger.info(f"Scan completed. Found {len(vulnerabilities)} new vulnerabilities.")
        return len(vulnerabilities)

def main():
    """Main function"""
    scanner = CVEScanner()

    try:
        count = scanner.scan()
        if count is not None:
            print(f"Scan completed. Found {count} vulnerabilities.")
        else:
            print("Scan failed.")
    except Exception as e:
        logger.error(f"Scan failed with error: {e}")
        print(f"Error during scan: {e}")

if __name__ == "__main__":
    main()