"""
CVE Monitoring Package for Forward Loop Project
"""

__version__ = "0.1.0"
__author__ = "Forward Loop Team"

# Import main components
from .scan import CVEScanner
from .dashboard import CVEHandler

__all__ = ["CVEScanner", "CVEHandler"]