// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.5.1;

contract HandoverCheck {
    struct Inspection {
        bytes32 digest;
        uint8 condition;
    }

    struct Report {
        bytes32 digest;
        uint8 approvals;
    }

    struct Handover {
        address carrier;
        address dealer;
        uint256 activeVersion;
        bool closed;
        mapping(address => Inspection) inspections;
        mapping(uint256 => Report) reports;
    }

    mapping(bytes32 => Handover) private handovers;

    event HandoverOpened(bytes32 indexed id, address indexed carrier, address indexed dealer);
    event InspectionSubmitted(bytes32 indexed id, address indexed participant, uint8 condition, bytes32 digest);
    event ReportProposed(bytes32 indexed id, uint256 indexed version, address indexed participant, bytes32 digest);
    event ReportApproved(bytes32 indexed id, uint256 indexed version, address indexed participant, bytes32 digest);
    event HandoverClosed(bytes32 indexed id, uint256 indexed version, bytes32 digest);

    function openHandover(bytes32 id, address dealer) external {
        require(id != bytes32(0) && handovers[id].carrier == address(0), "Case ID unavailable");
        require(dealer != address(0) && dealer != msg.sender, "Two distinct wallets required");
        Handover storage h = handovers[id];
        h.carrier = msg.sender;
        h.dealer = dealer;
        emit HandoverOpened(id, msg.sender, dealer);
    }

    function participantBit(Handover storage h) private view returns (uint8) {
        require(msg.sender == h.carrier || msg.sender == h.dealer, "Assigned wallet required");
        require(!h.closed, "Handover already closed");
        return msg.sender == h.carrier ? 1 : 2;
    }

    function submitInspection(bytes32 id, uint8 condition, bytes32 digest) external {
        Handover storage h = handovers[id];
        participantBit(h);
        require(condition == 1 || condition == 2, "Invalid inspection condition");
        require(digest != bytes32(0), "Document digest required");
        require(h.inspections[msg.sender].digest == bytes32(0), "Inspection already recorded");
        h.inspections[msg.sender] = Inspection(digest, condition);
        emit InspectionSubmitted(id, msg.sender, condition, digest);
    }

    function proposeFinalReport(bytes32 id, uint256 expectedVersion, bytes32 digest) external {
        Handover storage h = handovers[id];
        participantBit(h);
        require(h.inspections[h.carrier].condition != 0 && h.inspections[h.dealer].condition != 0, "Both inspections required");
        require(expectedVersion == h.activeVersion + 1, "Report version changed");
        require(digest != bytes32(0) && digest != h.reports[h.activeVersion].digest, "New document digest required");
        h.activeVersion = expectedVersion;
        h.reports[expectedVersion] = Report(digest, 0);
        emit ReportProposed(id, expectedVersion, msg.sender, digest);
    }

    function approveFinalReport(bytes32 id, uint256 version, bytes32 digest) external {
        Handover storage h = handovers[id];
        uint8 role = participantBit(h);
        Report storage report = h.reports[version];
        require(version != 0 && version == h.activeVersion && report.digest == digest, "Approve the current document");
        require((report.approvals & role) == 0, "Wallet already approved");
        report.approvals = report.approvals | role;
        emit ReportApproved(id, version, msg.sender, digest);
        if (report.approvals == 3) {
            h.closed = true;
            emit HandoverClosed(id, version, digest);
        }
    }

    function getHandover(bytes32 id) external view returns (address carrier, address dealer, uint256 activeVersion, bool closed) {
        Handover storage h = handovers[id];
        return (h.carrier, h.dealer, h.activeVersion, h.closed);
    }

    function getInspection(bytes32 id, address participant) external view returns (bytes32 digest, uint8 condition) {
        Inspection storage inspection = handovers[id].inspections[participant];
        return (inspection.digest, inspection.condition);
    }

    function getReport(bytes32 id, uint256 version) external view returns (bytes32 digest, uint8 approvals) {
        Report storage report = handovers[id].reports[version];
        return (report.digest, report.approvals);
    }
}
