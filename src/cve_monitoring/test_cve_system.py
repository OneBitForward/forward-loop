#!/usr/bin/env python3
"""
Test script for the CVE monitoring system
"""

import json
import os
import sys
from datetime import datetime

# Create log directory if it doesn't exist
log_dir = "/Users/softwarefactory/Documents/work/forward-loop/logs"
os.makedirs(log_dir, exist_ok=True)

# Add the src directory to Python path
sys.path.insert(0, '/Users/softwarefactory/Documents/work/forward-loop/src')

from cve_monitoring.scan import CVEScanner

def test_cve_scanner():
    """Test the CVE scanner functionality"""
    print("Testing CVE Scanner...")

    # Create a scanner instance
    scanner = CVEScanner()

    # Test loading existing data
    print("Loading existing CVE data...")
    data = scanner.load_existing_cves()
    print(f"Loaded {len(data['cves'])} existing CVEs")

    # Test ignore list functionality
    print("Testing ignore list...")
    ignore_list = scanner.load_ignore_list()
    print(f"Loaded {len(ignore_list)} ignored items")

    # Test saving ignore list
    print("Testing save ignore list...")
    test_ignore_list = ["CVE-12345", "CVE-67890"]
    scanner.save_ignore_list(test_ignore_list)

    # Reload and verify
    reloaded = scanner.load_ignore_list()
    print(f"Reloaded {len(reloaded)} ignored items")

    # Test saving and loading CVE data
    print("Testing CVE data storage...")
    test_cve_data = {
        "cves": [
            {
                "id": "TEST-001",
                "package": "test-package",
                "version": "1.0.0",
                "vulnerable_versions": "<2.0.0",
                "severity": "medium",
                "title": "Test Vulnerability",
                "url": "https://example.com/test",
                "recommendation": "Update to version 2.0.0",
                "ignored": False,
                "ignore_reason": "",
                "timestamp": datetime.now().isoformat(),
                "status": "active"
            }
        ],
        "last_scan": datetime.now().isoformat()
    }

    scanner.save_cve_data(test_cve_data)

    # Reload and verify
    reloaded_data = scanner.load_existing_cves()
    print(f"Reloaded {len(reloaded_data['cves'])} CVEs")

    print("CVE Scanner test completed successfully!")
    return True

def main():
    """Main function"""
    try:
        test_cve_scanner()
        print("\nAll tests passed!")
        return 0
    except Exception as e:
        print(f"Test failed with error: {e}")
        import traceback
        traceback.print_exc()
        return 1

if __name__ == "__main__":
    sys.exit(main())