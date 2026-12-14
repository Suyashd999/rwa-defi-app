// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AssetOnboarding} from "./AssetOnboarding.sol";

/// @title AssetOnboardingLens
/// @notice Read-only paged views over AssetOnboarding (spec 2.1: moved out of AssetOnboarding to keep it
/// under the EIP-170 size limit). Signatures and semantics are those of spec 2.3.
contract AssetOnboardingLens {
    uint256 public constant MAX_PAGE = 100;

    AssetOnboarding public immutable onboarding;

    constructor(address onboarding_) {
        require(onboarding_ != address(0), "zero address");
        onboarding = AssetOnboarding(onboarding_);
    }

    /// @notice Applications `fromId..toId` inclusive (1-based); `toId` is clamped to applicationCount,
    /// `fromId == 0` is treated as 1; at most MAX_PAGE per call ("range too large").
    function getApplications(uint256 fromId, uint256 toId)
        external
        view
        returns (AssetOnboarding.Application[] memory out)
    {
        uint256 count = onboarding.applicationCount();
        if (fromId == 0) fromId = 1;
        if (toId > count) toId = count;
        if (fromId > toId) return new AssetOnboarding.Application[](0);
        uint256 n = toId - fromId + 1;
        require(n <= MAX_PAGE, "range too large");
        out = new AssetOnboarding.Application[](n);
        for (uint256 i; i < n; ++i) out[i] = onboarding.getApplication(fromId + i);
    }

    /// @notice Issuers at 0-based indices `fromIndex..toIndex` inclusive of `issuerList`; `toIndex` is clamped
    /// to issuerCount() - 1; empty list (or `fromIndex` past the end) returns empty arrays; at most MAX_PAGE.
    function getIssuers(uint256 fromIndex, uint256 toIndex)
        external
        view
        returns (address[] memory addrs, AssetOnboarding.IssuerProfile[] memory profiles)
    {
        uint256 count = onboarding.issuerCount();
        if (count == 0 || fromIndex >= count) return (new address[](0), new AssetOnboarding.IssuerProfile[](0));
        if (toIndex > count - 1) toIndex = count - 1;
        if (fromIndex > toIndex) return (new address[](0), new AssetOnboarding.IssuerProfile[](0));
        uint256 n = toIndex - fromIndex + 1;
        require(n <= MAX_PAGE, "range too large");
        addrs = new address[](n);
        profiles = new AssetOnboarding.IssuerProfile[](n);
        for (uint256 i; i < n; ++i) {
            address a = onboarding.issuerList(fromIndex + i);
            addrs[i] = a;
            profiles[i] = onboarding.getIssuer(a);
        }
    }
}
