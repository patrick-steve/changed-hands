// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title PayeeGate
/// @notice The whitelist is the pin. A Bloxchain BasicAccount whitelists only `PayeeGate.pay`, and the
///         gate pays only addresses its owner has pinned. Bloxchain's guard checks (target, selector);
///         this gate adds the payee check Bloxchain does not have natively.
/// @dev The account approves this gate once; `pay` can only be called by that account, so the
///      allowance is usable only through the account's own governed execution. The token is fixed at
///      deployment, so the agent's single permission (`pay(to, amount)`) has no free parameter but
///      the payee and the amount.
contract PayeeGate {
    /// @notice Human owner: the only address that can pin or unpin a payee.
    address public immutable owner;
    /// @notice The governed Bloxchain account whose tokens this gate moves.
    address public immutable account;
    /// @notice The only token this gate pays in.
    IERC20 public immutable token;
    /// @notice payee => pinned. The whitelist is the pin.
    mapping(address => bool) public pinned;

    event PayeePinned(address indexed payee, bool pinned);
    event Paid(address indexed to, uint256 amount);

    error NotOwner(address caller);
    error NotAccount(address caller);
    error NotPinned(address to);
    error TransferFailed();

    constructor(address owner_, address account_, IERC20 token_) {
        owner = owner_;
        account = account_;
        token = token_;
    }

    /// @notice Pin (or unpin) a payee. The owner approves a new payee once; repeat payments are autonomous.
    function setPinned(address payee, bool isPinned) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        pinned[payee] = isPinned;
        emit PayeePinned(payee, isPinned);
    }

    /// @notice Pay `amount` of `token` from the governed account to `to`, only if `to` is pinned.
    /// @dev Reverts `NotPinned(to)` otherwise; inside a Bloxchain execution that becomes a FAILED record.
    function pay(address to, uint256 amount) external {
        if (msg.sender != account) revert NotAccount(msg.sender);
        if (!pinned[to]) revert NotPinned(to);
        if (!token.transferFrom(account, to, amount)) revert TransferFailed();
        emit Paid(to, amount);
    }
}
