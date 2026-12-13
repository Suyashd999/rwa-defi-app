// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract ComplianceRegistry is AccessControl {
    bytes32 public constant KYC_ADMIN = keccak256("KYC_ADMIN");
    uint64 public constant SELF_ATTEST_TTL = 30 days;
    bool public immutable testnetSelfAttest;

    struct Identity { bool verified; bool system; uint64 expiresAt; bytes32 claimHash; }
    mapping(address => Identity) public identities;

    event KYCStatusUpdated(address indexed user, bool verified, uint64 expiresAt, bytes32 claimHash);
    event SystemAddressSet(address indexed account, bool allowed);

    constructor(address admin, bool selfAttestEnabled) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(KYC_ADMIN, admin);
        testnetSelfAttest = selfAttestEnabled;
    }

    function isVerified(address a) external view returns (bool) {
        Identity memory id = identities[a];
        return id.system || (id.verified && id.expiresAt >= block.timestamp);
    }

    function setKYC(address user, bool ok, uint64 expiresAt, bytes32 claimHash) external onlyRole(KYC_ADMIN) {
        _set(user, ok, expiresAt, claimHash);
    }

    function selfAttest(bytes32 claimHash) external {
        require(testnetSelfAttest, "self-attest disabled");
        _set(msg.sender, true, uint64(block.timestamp) + SELF_ATTEST_TTL, claimHash);
    }

    function setSystem(address a, bool ok) external onlyRole(DEFAULT_ADMIN_ROLE) {
        identities[a].system = ok;
        emit SystemAddressSet(a, ok);
    }

    function _set(address user, bool ok, uint64 expiresAt, bytes32 claimHash) internal {
        Identity storage id = identities[user];
        id.verified = ok; id.expiresAt = expiresAt; id.claimHash = claimHash;
        emit KYCStatusUpdated(user, ok, expiresAt, claimHash);
    }
}
