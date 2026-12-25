#!/usr/bin/env python3
"""
CVE Fix Agent for Forward Loop Project
This script represents the automated agent that can fix certain CVEs.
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
        logging.FileHandler('/Users/softwarefactory/Documents/work/forward-loop/logs/cve_fix_agent.log'),
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger(__name__)

class CVEFixAgent:
    def __init__(self, project_dir="/Users/softwarefactory/Documents/work/forward-loop"):
        self.project_dir = project_dir
        self.data_dir = os.path.join(project_dir, "src", "cve_monitoring", "data")
        os.makedirs(self.data_dir, exist_ok=True)

    def get_package_manager(self):
        """Detect the package manager being used"""
        if os.path.exists(os.path.join(self.project_dir, "yarn.lock")):
            return "yarn"
        elif os.path.exists(os.path.join(self.project_dir, "package-lock.json")):
            return "npm"
        else:
            return "unknown"

    def fix_package(self, package_name, target_version=None):
        """Fix a specific package vulnerability by updating it"""
        try:
            logger.info(f"Attempting to fix package {package_name}")

            pm = self.get_package_manager()

            if pm == "yarn":
                # For yarn, use yarn add with specific version
                if target_version:
                    cmd = ["yarn", "add", f"{package_name}@{target_version}"]
                else:
                    cmd = ["yarn", "upgrade", package_name]

            elif pm == "npm":
                # For npm, use npm install with specific version
                if target_version:
                    cmd = ["npm", "install", f"{package_name}@{target_version}"]
                else:
                    cmd = ["npm", "update", package_name]
            else:
                logger.error("Unknown package manager")
                return False

            logger.info(f"Running command: {' '.join(cmd)}")

            result = subprocess.run(
                cmd,
                cwd=self.project_dir,
                capture_output=True,
                text=True,
                timeout=300  # 5 minute timeout
            )

            if result.returncode == 0:
                logger.info(f"Successfully fixed package {package_name}")
                return True
            else:
                logger.error(f"Failed to fix package {package_name}: {result.stderr}")
                return False

        except subprocess.TimeoutExpired:
            logger.error(f"Timeout while fixing package {package_name}")
            return False
        except Exception as e:
            logger.error(f"Error fixing package {package_name}: {e}")
            return False

    def get_fix_recommendation(self, cve_data):
        """Get the recommended fix for a CVE"""
        try:
            # This would normally look up the specific fix recommendation
            # For now, we'll provide basic recommendations based on vulnerability type

            if "recommendation" in cve_data and cve_data["recommendation"]:
                return cve_data["recommendation"]

            # If no explicit recommendation, generate one based on package info
            package = cve_data.get("package", "")
            severity = cve_data.get("severity", "unknown")

            if not package:
                return "No specific fix recommendation available"

            return f"Update {package} to the latest version or apply security patch"

        except Exception as e:
            logger.error(f"Error getting fix recommendation: {e}")
            return "Unable to determine fix recommendation"

    def fix_cve(self, cve_id):
        """Fix a specific CVE by updating the vulnerable package"""
        try:
            # Load existing CVE data
            cve_file = os.path.join(self.data_dir, "cves.json")

            if not os.path.exists(cve_file):
                logger.error("No CVE data file found")
                return {"status": "error", "message": "No CVE data available"}

            with open(cve_file, "r") as f:
                cve_data = json.load(f)

            # Find the specific CVE
            target_cve = None
            for cve in cve_data["cves"]:
                if cve.get("id") == cve_id:
                    target_cve = cve
                    break

            if not target_cve:
                return {"status": "error", "message": f"CVE {cve_id} not found"}

            package_name = target_cve.get("package")
            version = target_cve.get("version")

            if not package_name:
                return {"status": "error", "message": "No package information for CVE"}

            logger.info(f"Attempting to fix CVE {cve_id} in package {package_name}")

            # Get the recommended fix
            recommendation = self.get_fix_recommendation(target_cve)
            logger.info(f"Fix recommendation: {recommendation}")

            # Attempt to fix by updating the package
            success = self.fix_package(package_name, version)

            if success:
                # Update CVE status to fixed
                for cve in cve_data["cves"]:
                    if cve.get("id") == cve_id:
                        cve["status"] = "fixed"
                        cve["fixed_at"] = datetime.now().isoformat()
                        break

                # Save updated data
                with open(cve_file, "w") as f:
                    json.dump(cve_data, f, indent=2)

                logger.info(f"Successfully fixed CVE {cve_id}")
                return {
                    "status": "success",
                    "message": f"CVE {cve_id} fixed successfully",
                    "package_fixed": package_name
                }
            else:
                logger.error(f"Failed to fix CVE {cve_id}")
                return {
                    "status": "error",
                    "message": f"Failed to fix CVE {cve_id}"
                }

        except Exception as e:
            logger.error(f"Error in fix_cve: {e}")
            return {"status": "error", "message": f"Error fixing CVE: {e}"}

    def run_fix(self, cve_id):
        """Run the fix process for a specific CVE"""
        logger.info(f"Running fix agent for CVE {cve_id}")
        return self.fix_cve(cve_id)

def main():
    """Main function"""
    if len(sys.argv) < 2:
        print("Usage: python fix_agent.py <CVE_ID>")
        sys.exit(1)

    cve_id = sys.argv[1]
    agent = CVEFixAgent()

    try:
        result = agent.run_fix(cve_id)
        print(json.dumps(result, indent=2))
    except Exception as e:
        logger.error(f"Error running fix agent: {e}")
        print(f"Error: {e}")

if __name__ == "__main__":
    main()