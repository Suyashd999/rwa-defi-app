// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {RWAAssetToken} from "./RWAAssetToken.sol";

contract RWAFactory is AccessControl {
    mapping(bytes32 => address) public tokenByDocHash;
    address[] public allAssets;

    event AssetCreated(address indexed token, bytes32 indexed documentHash, string symbol);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function createAsset(
        string memory name,
        string memory symbol,
        address usdc,
        address registry,
        address admin,
        uint256 maxSupply,
        uint256 faceValuePerToken,
        uint64 maturity,
        bytes32 documentHash
    ) external onlyRole(DEFAULT_ADMIN_ROLE) returns (address) {
        require(tokenByDocHash[documentHash] == address(0), "document already tokenized");
        RWAAssetToken token = new RWAAssetToken(
            name, symbol, usdc, registry, admin, maxSupply, faceValuePerToken, maturity, documentHash
        );
        tokenByDocHash[documentHash] = address(token);
        allAssets.push(address(token));
        emit AssetCreated(address(token), documentHash, symbol);
        return address(token);
    }

    function assetCount() external view returns (uint256) {
        return allAssets.length;
    }
}
